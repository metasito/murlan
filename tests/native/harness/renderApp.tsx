import { afterEach, expect } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import React, { useEffect, useState } from 'react';
import { Dimensions } from 'react-native';
import { AppProviders } from '@/context/AppProviders';
import { useAuth, type AuthUser } from '@/context/AuthContext';
import { useGameSession, useGameTable, type LocalSession } from '@/context/GameContext';
import { OnlineGameProvider } from '@/context/OnlineGameContext';
import { useSessionReplaced } from '@/context/SocketContext';
import { useOnlineRouting } from '@/context/useOnlineRouting';
import type { GameState } from '@/lib/game/gameEngine';
import type { MatchState } from '@/lib/game/matchState';
import { encodeOfflineSave, OFFLINE_SAVE_KEY, type OfflineSave } from '@/lib/offlineSave';
import { queryClient } from '@/lib/query-client';
import { peekSocket } from '@/lib/socket';
import { AUTH_USER_KEY } from '@/lib/storageKeys';
import { route, type HttpRequest, type HttpReply } from '../mocks/http';
import { fakeSockets, type FakeSocket } from '../mocks/socketIo';

const auth = { settled: false, value: null as ReturnType<typeof useAuth> | null };
const local = { value: null as LocalSession | null, dealt: false, open: (_open: boolean) => {} };

// Runs after the testing library's cleanup unmounts: a query left in the app's client, or an ack
// left unanswered, holds a timer that keeps jest from exiting.
afterEach(() => {
  queryClient.clear();
  fakeSockets().forEach((socket) => socket.abandonAcks());
});

function AuthSettled() {
  const value = useAuth();
  useEffect(() => {
    auth.value = value;
    auth.settled = !value.loading;
  });
  return null;
}

function FollowTable() {
  useOnlineRouting();
  return null;
}

/** The way home `app/(online)/_layout.tsx` claims, which is what tells the app an online screen is up. */
function OnlineGroup() {
  const { leaveWith } = useSessionReplaced();
  useEffect(() => {
    leaveWith(() => {});
    return () => leaveWith(null);
  }, [leaveWith]);
  return null;
}

/** Holds the screen back until the saved match is resumed, as the app only navigates to the table once it is. */
function ResumedFirst({ held, children }: { held: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(!held);
  useEffect(() => {
    local.open = setOpen;
  }, []);
  return open ? children : null;
}

function LocalSessionProbe() {
  const value = useGameSession();
  const dealt = useGameTable().gameState !== null;
  useEffect(() => {
    local.value = value;
    local.dealt = dealt;
  });
  return null;
}

/**
 * Every query the screen asked for has its answer, and its readers have rendered it: query-core
 * hands a settled answer to its observers on a zero timeout, after `isFetching()` already reads 0.
 */
export const queriesSettled = async () => {
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
};

/** `gameState` as a single match the device saved, with nothing scored yet. */
export function offlineSave(
  gameState: GameState,
  match: Partial<MatchState> = {}
): Omit<OfflineSave, 'version'> {
  return {
    gameState,
    match: { length: 'single', target: 21, scores: {}, rounds: [], over: false, winners: [], isDraw: false, ...match },
    dealFirstSeat: 0,
  };
}

type Boot = {
  /** The session the server confirms; `null`, the default, answers 401. */
  user?: AuthUser | null;
  /** What the device cached from its last session; `user` unless set. */
  cached?: AuthUser | null;
  /** The boot's `GET /api/auth/me` answer, when it is not `user`'s. */
  me?: HttpReply | ((request: HttpRequest) => HttpReply | Promise<HttpReply>);
  /** False returns while the boot check is still out, for a screen's restoring state. */
  booted?: boolean;
  /** Under the online group's own provider, as `app/(online)/_layout.tsx` mounts it for `user`. */
  online?: boolean;
  /** With the online group's routing mounted too, which reads expo-router's `useSegments`. */
  follow?: boolean;
  /** The socket's handshake succeeds once mounted. */
  connected?: boolean;
  /** An offline match the device saved, which the player has already resumed. */
  offline?: Omit<OfflineSave, 'version'>;
  /** An offline match the device saved, not yet resumed. */
  saved?: Omit<OfflineSave, 'version'>;
  /** What the socket's own reconnect jitter draws from. */
  random?: () => number;
};

/** `ui` under the app's own provider stack, once the account has booted. */
export async function renderApp(
  ui: React.ReactElement,
  { user = null, cached = user, me, booted = true, online = false, follow = false, connected = false, offline, saved = offline, random }: Boot = {}
) {
  auth.settled = false;
  local.value = null;
  local.dealt = false;
  route('GET', '/api/auth/me', me ?? (user ? { body: user } : { status: 401 }));
  if (cached) await AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(cached));
  else await AsyncStorage.removeItem(AUTH_USER_KEY);
  if (saved) await AsyncStorage.setItem(OFFLINE_SAVE_KEY, encodeOfflineSave(saved));
  if (online && !user) throw new Error('the online group redirects a signed-out player to /auth');
  const screen = (node: React.ReactElement) =>
    online && user ? (
      <OnlineGameProvider userId={user.id}>
        <OnlineGroup />
        {follow && <FollowTable />}
        {node}
      </OnlineGameProvider>
    ) : (
      node
    );
  const app = (node: React.ReactElement, jitter = random) => (
    <AppProviders random={jitter}>
      <AuthSettled />
      <LocalSessionProbe />
      <ResumedFirst held={!!offline}>{screen(node)}</ResumedFirst>
    </AppProviders>
  );
  const view = await render(app(ui));
  // SafeAreaProvider renders nothing until the native side reports the window's insets, as a device does.
  const { width, height } = Dimensions.get('window');
  await fireEvent(view.container.queryAll((n) => n.type === 'RNCSafeAreaProvider')[0], 'insetsChange', {
    nativeEvent: { insets: { top: 0, right: 0, bottom: 0, left: 0 }, frame: { x: 0, y: 0, width, height } },
  });
  if (booted) await waitFor(() => expect(auth.settled).toBe(true));
  const socket = (): FakeSocket => {
    const live = peekSocket(user?.id);
    if (!live) throw new Error('the account has no socket');
    return live as unknown as FakeSocket;
  };
  if (connected) await act(async () => socket().open());
  if (offline) {
    await waitFor(() => expect(local.value?.bootSettled).toBe(true));
    let resumed = false;
    await act(async () => void (resumed = local.value!.resumeGame()));
    expect(resumed).toBe(true);
    await waitFor(() => expect(local.dealt).toBe(true));
    await act(async () => local.open(true));
  }
  return {
    ...view,
    /** `next` in place of the screen, under the same providers; `random` swaps the reconnect jitter's source. */
    rerender: (next: React.ReactElement, over: { random?: () => number } = {}) => view.rerender(app(next, over.random ?? random)),
    /** The signed-in account's socket, which a later render in the same file reuses. */
    socket,
    /** The player signing in as `next` through the login form's own call, which the server accepts. */
    signIn: async (next: AuthUser) => {
      route('POST', '/api/auth/login', { body: next });
      route('GET', '/api/auth/me', { body: next });
      await act(() => auth.value!.login(next.username, 'password'));
    },
    /** The session ending on this device, as every path that proves it gone ends it. */
    signOut: async () => {
      route('GET', '/api/auth/me', { status: 401 });
      await act(() => auth.value!.forgetSession());
    },
  };
}

/** `hook` rendered under the app, inside `wrap`, read back as `result.current`. */
export async function renderAppHook<T>(
  hook: () => T,
  { wrap = (node) => node, ...boot }: Boot & { wrap?: (node: React.ReactElement) => React.ReactElement } = {}
) {
  const result = {} as { current: T };
  function Capture() {
    result.current = hook();
    return null;
  }
  const view = await renderApp(wrap(<Capture />), boot);
  /** The same tree rendered again, as a parent's render does. */
  const rerender = () => view.rerender(wrap(<Capture />));
  return { ...view, rerender, result };
}
