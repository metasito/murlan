// tests/native/roomsGoHome.test.tsx — the rooms inside the online group lead back to the menu, under
// expo-router's own navigators: from inside the group "/" is its own lobby, and a mocked `router`
// counts that call as a right one.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent } from '@testing-library/react-native';
import { BackHandler, Platform } from 'react-native';
import { ExpoRoot, router, Stack, useNavigationContainerRef } from 'expo-router';
import { inMemoryContext } from 'expo-router/build/testing-library/context-stubs';
import OnlineLayout from '@/app/(online)/_layout';
import { awaitReturn, backHome, land } from '@/components/rooms/flightPlan';
import { FriendsLobbyScreen } from '@/components/screens/FriendsLobbyScreen';
import { QuickmatchScreen } from '@/components/screens/QuickmatchScreen';
import { en } from '@/locales/en';
import { renderApp } from './harness/renderApp';

const at = { root: () => undefined as unknown };
const Blank = () => null;
function Root() {
  const container = useNavigationContainerRef();
  React.useEffect(() => {
    at.root = () => container.getRootState();
  }, [container]);
  return <Stack />;
}
const TREE = inMemoryContext({
  _layout: Root,
  index: Blank,
  '(online)/_layout': OnlineLayout,
  '(online)/index': FriendsLobbyScreen,
  '(online)/quickmatch': QuickmatchScreen,
  '(online)/friends': Blank,
  '(online)/replay': Blank,
  '(online)/leaderboard': Blank,
  '(online)/history': Blank,
  '(online)/room': Blank,
  '(online)/game': Blank,
});

type Tree = { routes: { name: string; state?: Tree }[] };
const stack = () => (at.root() as Tree).routes[0]!.state!.routes.map(({ name }) => name);

let accounts = 0;
const boot = (location: string) =>
  renderApp(<ExpoRoot context={TREE} location={location} />, { user: { id: `u${++accounts}`, username: 'Ana' }, connected: true });
const go = (to: string) => act(async () => router.push(to as never));

const ROOMS = [
  ['quick match', 'online', '/(online)/quickmatch'],
  ['the friends’ rooms', 'friends', '/(online)'],
] as const;
type View = Awaited<ReturnType<typeof boot>>;
const WAYS = [
  ['the back key', (view: View) => fireEvent.press(view.getByLabelText(en['common.back']))],
  ['Android’s back', () => act(async () => void asked.findLast((answer) => answer({ type: 'hardwareBackPress', timeStamp: 0 })))],
] as const;

/** Who answers Android's back, the last to ask first. */
let asked: Parameters<typeof BackHandler.addEventListener>[1][] = [];
beforeEach(() => {
  asked = [];
  // Asked for on Android alone: on the web the call itself is an error in the console.
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, answer) => {
    asked.push(answer);
    return { remove: () => void (asked = asked.filter((other) => other !== answer)) };
  });
});

describe.each(ROOMS)('%s', (_, mode, path) => {
  let forget = () => {};
  afterEach(() => {
    forget();
    backHome();
    jest.restoreAllMocks();
  });

  it.each(WAYS)('flown into from home, leads back to the menu by %s', async (_way, press) => {
    const view = await boot('/');
    forget = awaitReturn((_draft, ready) => ready());
    land({ draft: { mode, quick: '4' }, start: false, back: false });
    await go(path);
    expect(stack()).toEqual(['index', '(online)']);
    await press(view);
    expect(stack()).toEqual(['index']);
    await view.unmount();
  });

  it.each(WAYS)('opened by its address, leads to the menu by %s', async (_way, press) => {
    const view = await boot(path);
    await press(view);
    expect(stack()).toEqual(['index']);
    await view.unmount();
  });
});
