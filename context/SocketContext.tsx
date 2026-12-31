import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  useSyncExternalStore,
  ReactNode,
} from "react";
import { AppState } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { router } from "expo-router";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { learnFigures } from "@/lib/chosenFigures";
import { placeNow } from "@/lib/authRedirect";
import { api, hasServer } from "@/lib/query-client";
import { markStale, queryKey, readBefore, stale, useApi, type Answer, type ApiKey, type ListRead, type Row } from "@/lib/queries";
import { useAuth } from "@/context/AuthContext";
import {
  connectSocket,
  disconnectSocket,
  haltSocket,
  isHalted,
  reconnectSocket,
  reopenSocket,
  type DisconnectReason,
  peekSocket,
  subscribeToSockets,
  type Socket,
} from "@/lib/socket";
import { requireUpdate } from "@/lib/updateRequired";
import { keepHeldSeat } from "@/lib/tableHandles";
import { CLIENT_OUTDATED, type HeldSeat, type OnlineList } from "@/shared/protocol";
import { reportSocketClose } from "@/lib/errorReporting";
import { useNotification } from "@/context/NotificationContext";
import { SessionReplacedNotice } from "@/components/SessionReplacedNotice";
import { t, type ServerPayload } from "@/lib/i18n";
import { Reading } from "@/lib/theme";
import { DRAINING_SPREAD_MS, reconnectWaitMs } from "@/lib/reconnectDelay";
import { event, uiFeedback } from "@/lib/device/feedback";
import { goHome } from "@/lib/goHome";
import { sendInvite, undelivered } from "@/lib/sendIntent";
import type { FriendRequestAccepted, FriendRequestIncoming, GameInviteDto } from "@/shared/http";

/**
 * Seats a row the server sent with its announcement into the list a fetch
 * would have filled, so the badge and the friends list move on the frame the
 * banner does rather than a round trip later.
 *
 * The invalidation each caller keeps behind this is the reconciler: the pushed
 * row is the fast path, the fetch is the truth. The row is optional at every
 * call site — the far account may be gone when the announcement is built —
 * and without one the fetch does all of the work.
 */
function seatRow<P extends ListRead>(qc: QueryClient, key: ApiKey<P>, row: Row<P> | undefined) {
  if (!row) return;
  qc.setQueryData<Row<P>[]>(key, (rows = []) =>
    rows.some((r) => r.id === row.id) ? rows : [...rows, row]
  );
}

/**
 * The server closed this socket because the same account connected somewhere
 * else. Terminal by design: reconnecting would evict that other session in
 * turn, and the two would trade the account forever.
 */
export const SESSION_REPLACED = "SESSION_REPLACED";

interface PendingInvite {
  from: string;
  roomCode: string;
}

interface Presence {
  onlineIds: ReadonlySet<string>;
  /** Asks the server who is online now: `friend:get_online_list`. */
  refresh: () => void;
}

interface ReplacedSession {
  /** The account is open on another device, and has not been taken back here. */
  replaced: boolean;
  /** How the menu is reached from the replaced notice, while the online screens are up; null hands it back. */
  leaveWith: (leave: (() => void) | null) => void;
}

type InviteOpener = (roomCode: string) => void;
interface Invites {
  invites: PendingInvite[];
  /** The invite that just arrived, which the online hub prefills and asks about; never a move. */
  prompt: PendingInvite | null;
  /**
   * The room the player has asked to be put into, set by tapping Join on an
   * invite or by opening app/join/[code].tsx (a join link, a tapped invite
   * push), and consumed by the online group, which is the only place
   * `joinRoom` exists.
   *
   * Distinct from `prompt`, which only says one arrived: an invite that
   * merely turns up must never move anyone, and this is what separates "look
   * now" from "take me there".
   */
  accepted: string | null;
  accept: (roomCode: string) => void;
  dismiss: (roomCode: string) => void;
  /** Its join was sent: the invite leaves the list, and its row keeps the seat it holds. */
  hide: (roomCode: string) => void;
  clearPrompt: () => void;
  /** Retires `roomCode`'s acceptance only: one accepted since then is still waiting for its join. */
  clearAccepted: (roomCode: string) => void;
  /** What an invite's banner does when pressed, while the online screens are up; null hands it back. */
  openWith: (opener: InviteOpener | null) => void;
  /** Whether the screen in front shows an invitation itself, so that no banner says it a second time. */
  shownHere: (here: boolean) => void;
  /** `friend:invite` with its ack; false on a timeout or a refusal, and the player has been told either way. */
  send: (friendUserId: string, roomCode: string) => Promise<boolean>;
}

const askWhoIsOnline = (socket: Socket) => socket.emit("friend:get_online_list");

/** How long after a connect the server's online list may take before the lists are re-read without it. */
const ONLINE_LIST_OVERDUE_MS = 5_000;

/**
 * Away from the foreground longer than this, a socket that still says it is connected is asked to
 * prove it: iOS drops the connection of a suspended app without telling it, and the heartbeat
 * would take up to 25 s to notice.
 */
export const PROBE_AFTER_AWAY_MS = 5_000;
/** A radio waking from the background can take seconds to carry the first packet of a live connection. */
const PROBE_TIMEOUT_MS = 5_000;

// A retry the socket effect's cleanup cancelled, owed to whichever run takes the
// socket up next: lib/socket.ts outlives this effect and keeps the socket, and
// a dropped one with no retry pending would otherwise stay down.
const retriesOwed = new WeakSet<Socket>();

const NO_HIDDEN_INVITES: ReadonlySet<string> = new Set();
// One empty list, not `= []`: a fresh default every render would wake every invites reader.
const NO_INVITE_ROWS: GameInviteDto[] = [];
const NO_PROVIDER = Symbol("no SocketProvider");

// Separate contexts over one provider, so a friend coming online wakes only the
// presence readers, and the account-switch reset below stays in one place.
const ConnectionContext = createContext<Socket | null | typeof NO_PROVIDER>(NO_PROVIDER);
const ReplacedContext = createContext<ReplacedSession>({ replaced: false, leaveWith: () => {} });
const PresenceContext = createContext<Presence | null>(null);
const InvitesContext = createContext<Invites | null>(null);

export function useSocketConnection(): Socket | null {
  const socket = useContext(ConnectionContext);
  if (socket === NO_PROVIDER) throw new Error("useSocketConnection must be used within SocketProvider");
  return socket;
}

/**
 * Entering the online screens is the player's own act, so it is where a socket the server halted
 * (`SESSION_REPLACED`, left by "Torna al menu") is taken back. Nothing else reopens it: an
 * automatic retry would evict the other device, which would evict this one back.
 */
export function useResumeOnline(): void {
  const socket = useSocketConnection();
  useEffect(() => {
    if (socket && isHalted(socket)) reopenSocket(socket);
  }, [socket]);
}

export function useSessionReplaced(): ReplacedSession {
  return useContext(ReplacedContext);
}

export function usePresence(): Presence {
  const ctx = useContext(PresenceContext);
  if (!ctx) throw new Error("usePresence must be used within SocketProvider");
  return ctx;
}

export function useInvites(): Invites {
  const ctx = useContext(InvitesContext);
  if (!ctx) throw new Error("useInvites must be used within SocketProvider");
  return ctx;
}

export function SocketProvider({ children, random }: { children: ReactNode; random?: () => number }) {
  const { user, forgetSession } = useAuth();
  // The id, not the object: this is what the socket effect below keys on, and
  // `user` gets a new identity on every refetch of the same account.
  const userId = user?.id;
  const qc = useQueryClient();
  const { showNotification, notifyError, notifyServerError } = useNotification();
  // `lib/socket`'s map is already the one socket per user, so a copy here would
  // be a second answer to the same question for the effect below to keep in step.
  const socket = useSyncExternalStore(
    subscribeToSockets,
    () => peekSocket(userId),
    () => null
  );
  const [onlineIds, setOnlineIds] = useState<ReadonlySet<string>>(() => new Set());
  const [pendingInvite, setPendingInvite] = useState<PendingInvite | null>(null);
  // The row is the invite; the socket event and the push are both only "look
  // now". Holding this in component state instead was why an invite that
  // arrived while the socket was down could not be seen anywhere afterwards.
  const { data: inviteRows = NO_INVITE_ROWS } = useApi(queryKey("friends/invites"), {
    enabled: !!userId,
    refetchOnWindowFocus: true,
  });
  // The cached lists are one account's and their keys do not say whose. Cleared
  // here, after this commit disabled every observer: a clear that lands first lets
  // an earlier render's pending effect refetch them with the dead session.
  const signedInRef = useRef(userId);
  useEffect(() => {
    if (signedInRef.current && !userId) qc.clear();
    signedInRef.current = userId;
  }, [userId, qc]);
  // Keyed by account rather than reset on sign-out: a render after the clear
  // above re-subscribes the invites query and puts it back in the emptied cache.
  // One set per account, because a callback can settle after its account signed
  // out (a decline's rejection) and must land in that account's set alone.
  const [hidden, setHidden] = useState<ReadonlyMap<string | undefined, ReadonlySet<string>>>(
    () => new Map()
  );
  const hiddenInvites = hidden.get(userId) ?? NO_HIDDEN_INVITES;
  const updateHiddenInvites = useCallback(
    (update: (codes: Set<string>) => void) =>
      setHidden((prev) => {
        const codes = new Set(prev.get(userId) ?? NO_HIDDEN_INVITES);
        update(codes);
        return new Map(prev).set(userId, codes);
      }),
    [userId]
  );
  const gameInvites = useMemo<PendingInvite[]>(
    () =>
      inviteRows
        .filter((row) => !hiddenInvites.has(row.roomCode))
        .map((row) => ({ from: row.fromUsername, roomCode: row.roomCode })),
    [inviteRows, hiddenInvites]
  );
  // Outlasts its notice, until the account is taken back here: the router leaves the table a render
  // after the press that closes the notice, and the table's guard reads this then.
  const [sessionReplaced, setSessionReplaced] = useState<{ payload: ServerPayload; noticeOpen: boolean } | null>(null);
  const socketRef = useRef<Socket | null>(null);
  // The socket's auth is a ticket-minting callback now, so the connected user
  // id has to be tracked here to tear the singleton down on logout.
  const connectedUserIdRef = useRef<string | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Consecutive failed attempts, for the backoff below. Reset on every
  // successful connect.
  const retryAttemptRef = useRef(0);
  // When a draining server said this socket may come back (`server:draining`); 0 once it has.
  const drainingUntilRef = useRef(0);
  // Through a ref, not the socket effect's deps: re-running that effect cancels a pending retry.
  const randomRef = useRef(random);
  const socialSeenRef = useRef<{ userId: string; social: string } | null>(null);
  useEffect(() => {
    randomRef.current = random;
  }, [random]);

  const clearInvite = useCallback(() => setPendingInvite(null), []);

  // Filtered on read rather than spliced from the cache: an accepted invite's row
  // stays on the server until seating, so any refetch before then would restore it.
  const hideGameInvite = useCallback(
    (roomCode: string) => updateHiddenInvites((codes) => codes.add(roomCode)),
    [updateHiddenInvites]
  );
  const unhideGameInvite = useCallback(
    (roomCode: string) => updateHiddenInvites((codes) => codes.delete(roomCode)),
    [updateHiddenInvites]
  );
  /**
   * Turning an invite down deletes it rather than hiding it. A dismissal that
   * only cleared the screen would come back on the next reconnect, and would
   * leave the host waiting for someone who has already said no.
   */
  const dismissGameInvite = useCallback(
    (roomCode: string) => {
      hideGameInvite(roomCode);
      void api("DELETE friends/invites/:roomCode", { params: { roomCode } })
        .catch(() => unhideGameInvite(roomCode))
        .finally(() => markStale(qc, [queryKey("friends/invites")]));
    },
    [qc, hideGameInvite, unhideGameInvite]
  );

  const [acceptedInvite, setAcceptedInvite] = useState<string | null>(null);
  // Leaving `pendingInvite` up would reopen the code prompt over the join this starts, for the same
  // room. The list keeps the invite until that join is sent (`hide`): a player asked first whether to
  // leave their table may still say no.
  const acceptInvite = useCallback((roomCode: string) => {
    setPendingInvite((pending) => (pending?.roomCode === roomCode ? null : pending));
    setAcceptedInvite(roomCode);
  }, []);
  const clearAcceptedInvite = useCallback(
    (roomCode: string) => setAcceptedInvite((accepted) => (accepted === roomCode ? null : accepted)),
    []
  );

  const inviteOpenerRef = useRef<InviteOpener | null>(null);
  // Away from the online screens the join waits in the acceptance, and `useOnlineRouting` sends it once they are up.
  const enterInvited = useCallback(
    (roomCode: string) => {
      acceptInvite(roomCode);
      router.push("/(online)");
    },
    [acceptInvite]
  );
  const invitesShownRef = useRef(false);
  const showInvitesHere = useCallback((here: boolean) => {
    invitesShownRef.current = here;
  }, []);
  const openInvitesWith = useCallback((opener: InviteOpener | null) => {
    inviteOpenerRef.current = opener;
  }, []);

  /**
   * Claims the account back on this device. The only way out of the replaced
   * state: nothing reconnects on its own once the server has said the session
   * moved.
   */
  const reconnectHere = useCallback(() => {
    setSessionReplaced(null);
    const socket = socketRef.current;
    if (!socket) return;
    reopenSocket(socket);
  }, []);

  const leaveOnlineRef = useRef<(() => void) | null>(null);
  const leaveWith = useCallback((leave: (() => void) | null) => {
    leaveOnlineRef.current = leave;
  }, []);
  const leaveReplaced = useCallback(() => {
    setSessionReplaced((cur) => cur && { ...cur, noticeOpen: false });
    if (leaveOnlineRef.current) leaveOnlineRef.current();
    else goHome();
  }, []);
  const replaced = sessionReplaced !== null;
  const replacedSession = useMemo(() => ({ replaced, leaveWith }), [replaced, leaveWith]);

  // Everything below describes one account's connection, so the account
  // changing — signing out, or signing in as someone else — retires all of it in
  // the same render. Left to the effect, a new session would read the previous
  // one's answers for a frame.
  const [shownUserId, setShownUserId] = useState(userId);
  if (userId !== shownUserId) {
    setShownUserId(userId);
    setOnlineIds(new Set());
    setSessionReplaced(null);
    setPendingInvite(null);
    setAcceptedInvite(null);
  }

  useEffect(() => {
    if (!userId || !hasServer()) {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (socketRef.current) {
        const uid = connectedUserIdRef.current;
        if (uid) disconnectSocket(uid);
        socketRef.current = null;
        connectedUserIdRef.current = null;
      }
      return;
    }

    // The ticket endpoint reported the session is dead (401): no amount of
    // retrying will ever succeed. Stop hammering it, log out locally and
    // send the user back to auth instead of looping forever.
    // Bound to this run alone: after an account switch the previous socket can
    // still be minting, and its 401 says nothing about the session now signed in.
    let bound = true;
    const onAuthFailure = () => {
      if (!bound) return;
      halt();
      const next = placeNow();
      void forgetSession().finally(() => router.replace({ pathname: "/auth", params: { notice: "sessionEnded", next } }));
    };
    const socket = connectSocket(userId, { onAuthFailure });
    socketRef.current = socket;
    connectedUserIdRef.current = userId;

    // socket.io's own reconnection is off (lib/socket.ts), so this is the only
    // loop: a failed attempt and every disconnect the client did not ask for
    // come back here.
    const retryLater = () => {
      if (isHalted(socket)) return;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      const delay = reconnectWaitMs(retryAttemptRef.current++, drainingUntilRef.current - Date.now(), randomRef.current);
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null;
        if (!socket.connected) reopenSocket(socket);
      }, delay);
    };
    // A pending retry is what a dropped socket looks like between attempts; with none, `active` is an
    // attempt under way. One begun on a network since left, or before the app slept, may never settle.
    const retryNow = (staleAttempt: boolean) => {
      if (drainingUntilRef.current > Date.now()) return;
      if (!retryTimerRef.current) {
        if (staleAttempt && socket.active && !isHalted(socket)) reconnectSocket(socket);
        return;
      }
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
      reopenSocket(socket);
    };
    const halt = () => {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      retryAttemptRef.current = 0;
      haltSocket(socket);
    };

    // A server that failed to read the friends at connect pushes no list: the rows are re-read anyway.
    let listOverdue: ReturnType<typeof setTimeout> | null = null;
    const stopWaitingForList = () => {
      if (listOverdue) clearTimeout(listOverdue);
      listOverdue = null;
    };

    const onConnect = () => {
      setSessionReplaced(null);
      retryAttemptRef.current = 0;
      drainingUntilRef.current = 0;
      stopWaitingForList();
      listOverdue = setTimeout(() => {
        listOverdue = null;
        markStale(qc, stale.onReconnect);
      }, ONLINE_LIST_OVERDUE_MS);
      // The server takes a new connection for one in sight.
      if (AppState.currentState === "background") reportHidden(true);
    };
    // Unsent while down, not buffered: the next connect says what is true then.
    const reportHidden = (hidden: boolean) => {
      if (socket.connected) socket.emit("socket:visibility", { hidden });
    };

    const onDisconnect = (reason: DisconnectReason) => {
      stopWaitingForList();
      reportSocketClose(reason);
      if (reason !== "io client disconnect") retryLater();
    };

    const onDraining = ({ reconnectAfterMs }: { reconnectAfterMs: number }) => {
      drainingUntilRef.current = Date.now() + Math.min(Math.max(0, reconnectAfterMs), DRAINING_SPREAD_MS);
    };

    const onConnectError = (err: Error) => {
      // Retrying cannot help: this bundle is below the server's floor.
      if (err.message === CLIENT_OUTDATED) return requireUpdate();
      retryLater();
    };

    const probe = () =>
      socket.timeout(PROBE_TIMEOUT_MS).emit("socket:probe", {}, (err) => {
        if (err && bound && socket.connected) reconnectSocket(socket);
      });
    let awaySince: number | null = null;
    let slept = false;
    const onAppState = AppState.addEventListener("change", (state) => {
      // "inactive" (a pulled shade, an incoming call) is still looked at.
      if (state !== "inactive") reportHidden(state === "background");
      if (state !== "active") {
        slept = slept || state === "background";
        if (awaySince === null) awaySince = Date.now();
        return;
      }
      const away = awaySince === null ? 0 : Date.now() - awaySince;
      const wasAsleep = slept;
      awaySince = null;
      slept = false;
      if (!socket.connected) retryNow(wasAsleep);
      else if (away > PROBE_AFTER_AWAY_MS) probe();
    });
    // A phone that moves from Wi-Fi to mobile data leaves a socket that still says it is connected
    // until the heartbeat gives up, most of a turn.
    let network: string | null = null;
    const stopNetInfo = NetInfo.addEventListener(({ type, isConnected }) => {
      const moved = network !== null && type !== network;
      network = type;
      if (!socket.connected) retryNow(moved && isConnected !== false);
      else if (moved && isConnected !== false) probe();
    });

    // The server pushes this on every connect. Anything that happened while the socket was down
    // was pushed to nobody, and no second attempt is ever made: the rows are the truth, so a
    // social version other than the last one seen, or none, is where we ask again — otherwise a
    // friend request sent to someone offline is invisible to them.
    const onOnlineList = ({ onlineIds: ids, lastSeen, social, socialAgeMs }: OnlineList) => {
      stopWaitingForList();
      setOnlineIds(new Set(ids));
      if (lastSeen) {
        qc.setQueryData<Answer<"friends">>(
          queryKey("friends"),
          (friends) => friends?.map((f) => (lastSeen[f.id] ? { ...f, lastSeen: lastSeen[f.id]! } : f))
        );
      }
      const seen = socialSeenRef.current;
      if (social === undefined || seen?.userId !== userId || seen.social !== social) {
        // Lists read at launch, just before this first connect, are asked again only if something changed since.
        const firstSeen = seen?.userId !== userId && socialAgeMs !== undefined;
        markStale(qc, firstSeen ? readBefore(qc, stale.onReconnect, socialAgeMs) : stale.onReconnect);
      }
      socialSeenRef.current = social === undefined ? null : { userId, social };
    };

    const onFriendStatus = ({
      userId: friendId,
      online,
      lastSeen,
    }: {
      userId: string;
      online: boolean;
      lastSeen?: string;
    }) => {
      setOnlineIds((prev) => {
        const next = new Set(prev);
        if (online) {
          next.add(friendId);
        } else {
          next.delete(friendId);
        }
        return next;
      });
      // The row reads its time from this cache, which otherwise keeps whatever
      // GET friends returned while the friend was still online — their
      // previous disconnect, not the one just announced.
      if (lastSeen) {
        qc.setQueryData<Answer<"friends">>(
          queryKey("friends"),
          (friends) => friends?.map((f) => (f.id === friendId ? { ...f, lastSeen } : f))
        );
      }
    };

    const onRequestIncoming = ({ from, request }: FriendRequestIncoming) => {
      learnFigures(request);
      seatRow(qc, queryKey("friends/requests"), request);
      markStale(qc, [queryKey("friends/requests")]);
      showNotification({
        type: "friend_request",
        title: t("notifications.friendRequestTitle"),
        message: t("notifications.friendRequestBody", { name: from }),
        brief: t("notifications.friendRequestBrief", { name: from }),
        onPress: () => router.push("/(online)/friends"),
      });
    };

    const onRequestAccepted = ({ by, friend }: FriendRequestAccepted) => {
      learnFigures(friend);
      seatRow(qc, queryKey("friends"), friend);
      markStale(qc, stale.friendAccepted);
      askWhoIsOnline(socket);
      showNotification({
        type: "friend_accepted",
        title: t("notifications.friendAcceptedTitle"),
        message: t("notifications.friendAcceptedBody", { name: by }),
        brief: t("notifications.friendAcceptedTitle"),
        onPress: () => router.push("/(online)/friends"),
      });
    };

    const onInvite = ({ from, roomCode }: { from: string; roomCode: string }) => {
      event([{ kind: "invited" }]);
      setPendingInvite({ from, roomCode });
      unhideGameInvite(roomCode);
      markStale(qc, [queryKey("friends/invites")]);
      if (invitesShownRef.current) {
        uiFeedback("medium");
        return;
      }
      showNotification({
        type: "game_invite",
        title: t("notifications.gameInviteTitle", { name: from }),
        brief: t("home.inviteWaiting", { name: from }),
        message: t("notifications.gameInviteBody", { code: roomCode }),
        duration: Reading.invite,
        onPress: () => (inviteOpenerRef.current ?? enterInvited)(roomCode),
      });
    };

    // An invite this account holds has stopped being good — its room started,
    // or emptied and closed. The list is cached with `staleTime: Infinity`, so
    // without this the banner outlives the room it points at until the next
    // reconnect. The code names which room died, and nothing more: which
    // invites survive is the server's answer to give, so the list is re-asked.
    const onInviteRetired = ({ roomCode }: { roomCode: string }) => {
      setPendingInvite((prev) => (prev?.roomCode === roomCode ? null : prev));
      markStale(qc, [queryKey("friends/invites")]);
    };

    // The invite itself is still good either way, so the list is simply re-asked
    // — it filters on the seat count already. No banner on the way back: a
    // stranger leaving a lobby is not an invitation.
    const onRoomJoinable = ({ roomCode, joinable }: { roomCode: string; joinable: boolean }) => {
      if (!joinable) setPendingInvite((prev) => (prev?.roomCode === roomCode ? null : prev));
      markStale(qc, [queryKey("friends/invites")]);
    };

    // Keep the whole payload: the server emits a stable `code` (plus `params`)
    // alongside a plain-text `message`, so the client can render it in the
    // player's own language. `translateServerPayload` falls back to the
    // server's plain text if the code is unknown to this build.
    const onFriendError = (payload: ServerPayload) => {
      notifyServerError(payload);
    };
    const onSeatHeld = (seat: HeldSeat) => void keepHeldSeat(seat);
    const onSocketError = (payload: ServerPayload) => {
      if (payload.code === SESSION_REPLACED) {
        halt();
        // Only an online screen has stopped working. Anywhere else the game in hand needs no server, and going
        // online again takes the account back by itself (`useResumeOnline`).
        setSessionReplaced({ payload, noticeOpen: leaveOnlineRef.current !== null });
        return;
      }
      notifyServerError(payload);
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.on("server:draining", onDraining);
    socket.on("seat:held", onSeatHeld);
    socket.on("friend:online_list", onOnlineList);
    socket.on("friend:status", onFriendStatus);
    socket.on("friend:request_incoming", onRequestIncoming);
    socket.on("friend:request_accepted", onRequestAccepted);
    socket.on("friend:invite", onInvite);
    socket.on("friend:invite_retired", onInviteRetired);
    socket.on("friend:room_joinable", onRoomJoinable);
    socket.on("friend:error", onFriendError);
    socket.on("socket:error", onSocketError);

    if (socket.connected) askWhoIsOnline(socket);
    if (retriesOwed.delete(socket) && !socket.connected) retryLater();

    return () => {
      bound = false;
      stopWaitingForList();
      onAppState.remove();
      stopNetInfo();
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
        retriesOwed.add(socket);
      }
      socket.off("connect", onConnect);
      socket.off("seat:held", onSeatHeld);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      socket.off("server:draining", onDraining);
      socket.off("friend:online_list", onOnlineList);
      socket.off("friend:status", onFriendStatus);
      socket.off("friend:request_incoming", onRequestIncoming);
      socket.off("friend:request_accepted", onRequestAccepted);
      socket.off("friend:invite", onInvite);
      socket.off("friend:invite_retired", onInviteRetired);
      socket.off("friend:room_joinable", onRoomJoinable);
      socket.off("friend:error", onFriendError);
      socket.off("socket:error", onSocketError);
    };
  }, [userId, forgetSession, qc, showNotification, notifyServerError, unhideGameInvite, enterInvited]);

  const refresh = useCallback(() => {
    if (socket) askWhoIsOnline(socket);
  }, [socket]);
  const presence = useMemo(() => ({ onlineIds, refresh }), [onlineIds, refresh]);

  // A refusal arrives as `friend:error` too, and `onFriendError` tells it: only silence is told here.
  const send = useCallback(
    async (friendUserId: string, roomCode: string) => {
      const outcome = await sendInvite(socket, { friendUserId, roomCode });
      if (undelivered(outcome)) {
        notifyError(t("room.requestNotDelivered"), { duration: Reading.notice });
      }
      return outcome.ok;
    },
    [socket, notifyError]
  );

  const invites = useMemo(
    () => ({
      invites: gameInvites,
      prompt: pendingInvite,
      accepted: acceptedInvite,
      accept: acceptInvite,
      dismiss: dismissGameInvite,
      hide: hideGameInvite,
      clearPrompt: clearInvite,
      clearAccepted: clearAcceptedInvite,
      openWith: openInvitesWith,
      shownHere: showInvitesHere,
      send,
    }),
    [
      gameInvites,
      pendingInvite,
      acceptedInvite,
      acceptInvite,
      dismissGameInvite,
      hideGameInvite,
      clearInvite,
      clearAcceptedInvite,
      openInvitesWith,
      showInvitesHere,
      send,
    ]
  );

  return (
    <ConnectionContext.Provider value={socket}>
      <PresenceContext.Provider value={presence}>
        <InvitesContext.Provider value={invites}>
          <ReplacedContext.Provider value={replacedSession}>{children}</ReplacedContext.Provider>
          {sessionReplaced?.noticeOpen ? (
            <SessionReplacedNotice payload={sessionReplaced.payload} onReconnect={reconnectHere} onLeave={leaveReplaced} />
          ) : null}
        </InvitesContext.Provider>
      </PresenceContext.Provider>
    </ConnectionContext.Provider>
  );
}
