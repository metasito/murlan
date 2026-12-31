import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, ReactNode } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { forgetWay } from "@/components/rooms/way";
import { setReportingAccount } from "@/lib/errorReporting";
import NetInfo from "@react-native-community/netinfo";
import { ApiError } from "@/lib/apiError";
import { api, requestOf, withTimeout, type Reply } from "@/lib/query-client";
import { useUnder13 } from "@/lib/device/ageSignal";
import type { AppleProof } from "@/lib/device/appleSignIn";
import { forgetPushRegistration } from "@/lib/device/pushRegistration";
import { ACCOUNT_KEYS, AUTH_USER_KEY as STORAGE_KEY, HAD_ACCOUNT_KEY } from "@/lib/storageKeys";
import { parseCachedUser, type AuthUser } from "@/lib/authUser";
import { learnFigures } from "@/lib/chosenFigures";
import { getLocale } from "@/lib/i18n";

export type { AuthUser };

/** What came of Apple's proof: signed in, one thing more to ask for, or a proof the server no longer takes. */
export type AppleOutcome = "in" | "username" | "password" | "expired";

const APPLE_OUTCOMES: Record<string, AppleOutcome | undefined> = {
  APPLE_USERNAME_REQUIRED: "username",
  APPLE_LINK_REQUIRED: "password",
  APPLE_TOKEN_INVALID: "expired",
};

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  /** The device's own copy of the account is not read yet, so `user` says nothing. */
  remembering: boolean;
  /** The server did not say who this is when the app asked, and is being asked again. */
  unanswered: boolean;
  /** Nobody has ever signed in on this device, so whoever is asked to has no account to do it with. */
  newcomer: boolean;
  login: (username: string, password: string) => Promise<void>;
  /** `more` answers what the last outcome asked for, with the same proof; `signal` calls it off. Throws `ApiError` for any other refusal. */
  loginWithApple: (proof: AppleProof, signal: AbortSignal, more?: { username?: string; password?: string }) => Promise<AppleOutcome>;
  /**
   * Resolves to the signed-in account, null when the follow-up
   * `GET auth/me` confirmed no session, or undefined when that
   * confirmation itself could not be reached (a dropped connection, a 5xx) —
   * see fetchMe()'s own contract below. The caller needs this to show a
   * coherent "check your email" state rather than guessing from `user`,
   * which a re-render can update out from under it.
   */
  register: (username: string, password: string, email: string) => Promise<AuthUser | null | undefined>;
  /** Throws `ApiError` when the server refuses; the account is left untouched. */
  rename: (username: string) => Promise<void>;
  /** The figure the account is drawn as, by its number (`shared/figure.ts`). */
  chooseFigure: (figure: number) => Promise<void>;
  /** Whether friends are offered this account's match to watch. */
  letFriendsWatch: (allowed: boolean) => Promise<void>;
  /** Throws `ApiError` when the current password is wrong; the account is left untouched. */
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  /** Gives the account an address, in place of one it has not verified. Throws `ApiError` once it has a verified one. */
  addEmail: (email: string) => Promise<void>;
  /**
   * Re-asks the server who we are, applying fetchMe()'s own contract below —
   * `undefined` (a dropped connection, a 5xx) leaves the cached user
   * standing rather than overwriting it with a guess.
   */
  refreshUser: () => Promise<void>;
  /** Local only: for a session the server has already ended. */
  forgetSession: () => Promise<void>;
  /** POSTs first and throws if that fails, leaving the session standing (a web cookie would sign the player straight back in). */
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Asks the server who we are.
 *
 * Uses a raw fetch (not api) so a 401 can be told apart from a transient
 * network failure instead of being swallowed identically: only a 401 proves the
 * session is gone. `undefined` means the question was not answered — a 5xx, a
 * dropped connection — and the caller must keep whatever it already had.
 */
async function fetchMe(): Promise<AuthUser | null | undefined> {
  try {
    return await withTimeout(async (signal) => {
      const [url, init] = requestOf("GET auth/me");
      const res = await fetch(url, { ...init, signal });
      if (res.status === 401) return null;
      if (!res.ok) return undefined;
      return (await res.json()) as Reply<"GET auth/me">;
    });
  } catch {
    return undefined;
  }
}

/**
 * Storage only caches state that is already set, so a failed write must not
 * fail the call that set it.
 */
async function cacheUser(data: AuthUser | null): Promise<void> {
  try {
    if (data) await AsyncStorage.multiSet([[STORAGE_KEY, JSON.stringify(data)], [HAD_ACCOUNT_KEY, "1"]]);
    else await AsyncStorage.removeItem(STORAGE_KEY);
  } catch {
    // The next boot asks the server anyway.
  }
}

/** How long between two questions to a server that does not answer. */
const ASK_AGAIN_MS = 10_000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [remembering, setRemembering] = useState(true);
  const [unanswered, setUnanswered] = useState(false);
  const [newcomer, setNewcomer] = useState(false);
  if (user && newcomer) setNewcomer(false);
  // Bumped whenever the session changes hands here, so an answer to a question
  // asked before the change cannot undo it when it lands after.
  const generation = useRef(0);

  // The one way a session ends here: whatever proved it gone, the account's
  // table handles go with the user, or the next account rejoins its table.
  const forgetSession = useCallback(async () => {
    generation.current++;
    forgetPushRegistration();
    setUser(null);
    await AsyncStorage.multiRemove(ACCOUNT_KEYS).catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    let again: ReturnType<typeof setInterval> | null = null;

    const stopAsking = () => {
      unsubscribe?.();
      unsubscribe = null;
      if (again) clearInterval(again);
      again = null;
    };

    /** Resolves true once the server has given a definitive answer. */
    const confirm = async (): Promise<boolean> => {
      const asked = generation.current;
      const result = await fetchMe();
      if (cancelled || asked !== generation.current) return true;
      if (result === undefined) return false;
      if (result === null) {
        await forgetSession();
        return true;
      }
      learnFigures(result);
      setUser(result);
      await cacheUser(result);
      return true;
    };

    (async () => {
      let settled = false;
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
        if (cancelled) return;
        const cached = parseCachedUser(raw);
        learnFigures(cached);
        if (cached) setUser(cached);
        else setNewcomer((await AsyncStorage.getItem(HAD_ACCOUNT_KEY).catch(() => "")) === null);
        if (cancelled) return;
        setRemembering(false);
        settled = await confirm();
      } catch {
        // Unanswered: retried below once connectivity returns.
      }
      if (cancelled) return;
      setLoading(false);
      if (settled) return;

      // Unanswered: the cached user stands until connectivity comes back and
      // the server can be asked again. Only an explicit false means offline —
      // null does not. A server that was down comes back without the device noticing anything.
      setUnanswered(true);
      let asking: Promise<boolean> | null = null;
      const ask = () => {
        if (!asking) asking = confirm().finally(() => (asking = null));
        void asking.then((done) => {
          if (!done || cancelled) return;
          setUnanswered(false);
          stopAsking();
        });
      };
      unsubscribe = NetInfo.addEventListener((state) => {
        if (state.isConnected !== false) ask();
      });
      again = setInterval(ask, ASK_AGAIN_MS);
    })();

    return () => {
      cancelled = true;
      stopAsking();
    };
  }, [forgetSession]);

  const userId = user?.id;
  useEffect(() => {
    forgetWay();
    void setReportingAccount(userId ?? null);
  }, [userId]);

  const login = useCallback(async (username: string, password: string) => {
    const data = await api("POST auth/login", { body: { username, password } });
    generation.current++;
    setUnanswered(false);
    setUser(data);
    await cacheUser(data);
  }, []);

  const loginWithApple = useCallback(async (proof: AppleProof, signal: AbortSignal, more?: { username?: string; password?: string }): Promise<AppleOutcome> => {
    let data;
    try {
      data = await api("POST auth/apple", { body: { ...proof, ...more }, signal });
    } catch (e: unknown) {
      const outcome = e instanceof ApiError ? APPLE_OUTCOMES[e.payload?.code ?? ""] : undefined;
      if (outcome) return outcome;
      throw e;
    }
    generation.current++;
    setUnanswered(false);
    setUser(data);
    await cacheUser(data);
    return "in";
  }, []);

  // The response body carries no user (#897 — it is the same neutral
  // { ok: true, code: "CHECK_YOUR_EMAIL" } whether or not the address was
  // already taken, and a user object in one case and not the other would
  // put the leak straight back). Who actually got signed in is answered the
  // same way a boot-time check already answers it: GET auth/me — and by
  // fetchMe()'s own contract, `undefined` means that question went
  // unanswered, not that it was answered "no". A flaky connection right
  // after a successful POST must not read as a sign-out.
  const register = useCallback(async (username: string, password: string, email: string) => {
    await api("POST auth/register", { body: { username, password, email, locale: getLocale() } });
    const asked = generation.current;
    const data = await fetchMe();
    if (data === undefined || asked !== generation.current) return undefined;
    if (data === null) {
      await forgetSession();
      return null;
    }
    generation.current++;
    setUnanswered(false);
    setUser(data);
    await cacheUser(data);
    return data;
  }, [forgetSession]);

  // Here rather than in the screen: the signed-in player lives in state *and*
  // in storage, and the boot check keeps what was stored whenever the server
  // cannot be reached. A rename that updated only the state would come back
  // under the old name on the next launch, offline, with nothing to see.
  const rename = useCallback(async (username: string) => {
    const asked = generation.current;
    const data = await api("PATCH users/me", { body: { username } });
    if (asked !== generation.current) return;
    setUser(data);
    await cacheUser(data);
  }, []);

  const chooseFigure = useCallback(async (figure: number) => {
    const asked = generation.current;
    const data = await api("POST users/me/figure", { body: { figure } });
    if (asked !== generation.current) return;
    setUser(data);
    await cacheUser(data);
  }, []);

  const letFriendsWatch = useCallback(async (allowed: boolean) => {
    const asked = generation.current;
    const data = await api("POST users/me/friends-may-watch", { body: { allowed } });
    if (asked !== generation.current) return;
    setUser(data);
    await cacheUser(data);
  }, []);

  // No local state to update: unlike rename, a password change doesn't touch
  // anything AuthContext holds, only the server's stored hash and its other
  // live sessions.
  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    await api("POST auth/change-password", { body: { currentPassword, newPassword } });
  }, []);

  // Like rename: the card that calls this (components/screens/ProfileScreen.tsx) hides itself off
  // `user.email`, so the state has to update in the same place the request
  // lands, not wait for the next GET auth/me poll.
  const addEmail = useCallback(async (email: string) => {
    const asked = generation.current;
    const data = await api("POST auth/add-email", { body: { email, locale: getLocale() } });
    if (asked !== generation.current) return;
    setUser(data);
    await cacheUser(data);
  }, []);

  // verify-email is the only caller today: redeeming a token changes one
  // field of the signed-in user (emailVerified) with no other side effect,
  // so re-asking is the whole of what it needs.
  const refreshUser = useCallback(async () => {
    const asked = generation.current;
    const data = await fetchMe();
    if (data === undefined || asked !== generation.current) return;
    if (data === null) return forgetSession();
    setUser(data);
    await cacheUser(data);
  }, [forgetSession]);

  const logout = useCallback(async () => {
    await api("POST auth/logout");
    setUnanswered(false);
    await forgetSession();
  }, [forgetSession]);

  // Whichever way they came to be signed in: a session kept from before, or a form sent before the answer.
  const under13 = useUnder13();
  useEffect(() => {
    if (under13 && userId) void api("POST auth/logout").catch(() => {}).then(forgetSession);
  }, [under13, userId, forgetSession]);

  const contextValue = useMemo(
    () => ({ user, loading, remembering, unanswered, newcomer, login, loginWithApple, register, rename, chooseFigure, letFriendsWatch, changePassword, addEmail, refreshUser, forgetSession, logout }),
    [user, loading, remembering, unanswered, newcomer, login, loginWithApple, register, rename, chooseFigure, letFriendsWatch, changePassword, addEmail, refreshUser, forgetSession, logout]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
