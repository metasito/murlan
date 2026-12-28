// tests/native/clippedShadow.test.tsx — on iOS a view that clips and has a shadow or an outline keeps its children in a
// box of its own, and React Native recycles it with that box: the next view made of it, anywhere in the app, mounts its
// children in the wrong place and the app stops with "Attempt to unmount a view which is mounted inside a different view"
// (react-native#60140). One such view is enough and no renderer shows it, so what the app is made of is drawn here
// and every host view of it held to the condition of `styleWouldClipOverflowInk` in RCTViewComponentView.mm.
//
// The second thing such a view hands on is a mask. One that clips to corners which are not all the same circle is cut by a
// `layer.mask`, `prepareForRecycle` leaves that on, and `invalidateLayer` turns back before it takes it off where the next view
// has no size. A play on the pile stands in views of no size: with the mask of the light over the hand its cards were gone.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import React, { useRef, useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { handCardSize } from '@/components/cardFaceModel';
import { CardView } from '@/components/CardView';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { GameTable } from '@/components/GameTable';
import { Note } from '@/components/parts/Note';
import { Depth } from '@/components/parts/Frame';
import { layoutHandRow } from '@/components/handLayout';
import { SettingsModal } from '@/components/SettingsModal';
import { HandLight } from '@/components/table/handLight';
import { litFan } from '@/components/table/handLightModel';
import { GameSettingsSheet } from '@/components/table/settingsSheet';
import { en } from '@/locales/en';
import { aThreePlayed, state } from '../support/game';
import { setWindow } from './harness/env';
import { queriesSettled, renderApp } from './harness/renderApp';
import { room } from './harness/wire';
import { route } from './mocks/http';
import { touch } from './harness/touch';
import { storeOf } from './tapHelpers';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canGoBack: () => true },
  useRouter: () => (jest.requireMock('expo-router') as { router: object }).router,
  usePathname: () => '/',
  useSegments: () => ['(online)'],
  useLocalSearchParams: () => ({}),
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
  useFocusEffect: (on: () => void) => (require('react') as typeof React).useEffect(on, [on]),
}));
jest.mock('expo-router/react-navigation', () => ({ ...jest.requireActual<object>('expo-router/react-navigation'), usePreventRemove: () => {} }));

const page = (load: () => unknown) => (load() as { default: React.ComponentType }).default;
const PAGES = {
  home: page(() => require('@/app/index')),
  auth: page(() => require('@/app/auth')),
  recover: page(() => require('@/app/recover')),
  profile: page(() => require('@/app/profile')),
  rules: page(() => require('@/app/rules')),
  bots: page(() => require('@/app/lobby')),
  friendsRoom: page(() => require('@/app/(online)/index')),
  quick: page(() => require('@/app/(online)/quickmatch')),
  waiting: page(() => require('@/app/(online)/room')),
  friends: page(() => require('@/app/(online)/friends')),
  standings: page(() => require('@/app/(online)/leaderboard')),
  history: page(() => require('@/app/(online)/history')),
};

/** What stands on each page only once it has what it shows, so neither its loading nor its failing passes for it. */
const STANDS: Record<Exclude<keyof typeof PAGES, 'waiting'>, string> = {
  home: 'home-play',
  auth: 'card-form',
  recover: 'input-recover-email',
  profile: 'look-table',
  rules: 'rules-values',
  bots: 'room-options',
  friendsRoom: 'code-board',
  quick: 'quickmatch-modes',
  friends: 'friend-row',
  standings: 'ladder-podium',
  history: 'history-names',
};

type Node = ReturnType<typeof screen.getByTestId>;
interface Fiber { type?: unknown; return: Fiber | null }

function madeBy(node: Node): string {
  const names: string[] = [];
  for (let at = (node as unknown as { unstable_fiber: Fiber | null }).unstable_fiber; at && names.length < 4; at = at.return) {
    const of = at.type as { displayName?: string; name?: string } | string | null | undefined;
    const name = of && typeof of !== 'string' && (of.displayName || of.name);
    if (name && !/^(View|Pressable|AnimatedComponent.*)$/.test(name)) names.push(name);
  }
  return names.join(' in ');
}

/** Every view on screen that clips and has a shadow or an outline, or clips by a mask, by the components it is made in. */
function clippedShadows(): string[] {
  const views = screen.container.queryAll((node: Node) => node.type !== 'Image', { deep: true } as never);
  expect(views.length).toBeGreaterThan(1);
  return views.flatMap((node: Node) => {
    const style = { ...StyleSheet.flatten(node.props.style), ...node.props.jestAnimatedStyle?.value } as Record<string, unknown>;
    const clips = /ScrollView/.test(node.type) || (style.overflow !== undefined && style.overflow !== 'visible');
    const inks = (!!style.boxShadow && style.boxShadow !== 'none') || !!style.outlineWidth;
    return clips && (inks || isMasked(style)) ? [`<${node.type} testID="${node.props.testID ?? ''}"> in ${madeBy(node)}`] : [];
  });
}

/** Whether iOS cuts what a view of this style holds by a mask: its corners are not all one circle. */
function isMasked(style: Record<string, unknown>): boolean {
  const { width, height, borderRadius = 0 } = style;
  const own = Object.keys(style).filter((key) => /^border.+Radius$/.test(key)).map((key) => style[key]);
  // With all four given, `borderRadius` is that of none.
  const corners = own.length < 4 ? [borderRadius, ...own] : own;
  return corners.some((r) => r !== corners[0]) || (String(corners[0]).endsWith('%') && (width === undefined || width !== height));
}

const METRICS = { frame: { x: 0, y: 0, width: 852, height: 393 }, insets: { top: 0, left: 47, right: 34, bottom: 0 } };
const HIDDEN = { includeHiddenElements: true };
const ANA = { id: 'u1', username: 'Ana' };
const noop = () => {};
const card = (rank: '3' | 'K' | 'A', suit: 'clubs' | 'spades' | 'hearts') => ({ id: `${rank}_${suit}`, rank, suit, isJoker: false }) as const;

describe('the check itself', () => {
  const Moving = () => <Animated.View style={[{ overflow: 'hidden' }, useAnimatedStyle(() => ({ outlineWidth: 2 }))]} />;
  it.each([
    ['in one style', <View key="v" style={[{ overflow: 'hidden' }, [{ boxShadow: '0px 1px 2px #000000' }]]} />, 1],
    ['half of it animated', <Moving key="v" />, 1],
    ['on what scrolls', <ScrollView key="v" style={{ boxShadow: '0px 1px 2px #000000' }} />, 1],
    ['the clip and corners of two kinds', <View key="v" style={{ overflow: 'hidden', borderRadius: 4, borderTopLeftRadius: 8 }} />, 1],
    ['the clip and corners that are no circle', <View key="v" style={{ overflow: 'hidden', borderRadius: '50%', width: 9, height: 4 }} />, 1],
    ['the clip and four round corners', <View key="v" style={{ overflow: 'hidden', borderRadius: 4 }} />, 0],
    ['the clip inside', <View key="v" style={{ boxShadow: '0px 1px 2px #000000' }}><View style={{ overflow: 'hidden' }} /></View>, 0],
  ])('sees %s', async (_, view, found) => {
    await render(<View><View />{view}</View>);
    expect(clippedShadows()).toHaveLength(found);
  });
});

describe('no view of these both clips and has a shadow or an outline', () => {
  afterEach(() => void jest.useRealTimers());
  beforeEach(() => {
    route('GET', '/api/friends', { body: [{ id: 'u2', username: 'Dita', lastSeen: null }] });
    for (const path of ['/api/friends/requests', '/api/friends/sent', '/api/replays', '/api/stats/achievements']) route('GET', path, { body: [] });
    route('GET', '/api/ratings/me', { body: { season: '2026-08', rating: 1234, rounds: 30, provisional: false } });
    route('GET', '/api/ratings/leaderboard', { body: [ANA.username, 'Dita', 'Besi', 'Luan'].map((username, i) => ({ userId: `u${i + 1}`, username, rating: 1300 - i, rounds: 30 })) });
    route('GET', '/api/stats/history', {
      body: [{ id: 'h1', userId: 'u1', finishedAt: '2026-08-19T00:00:00.000Z', gameMode: 'free_for_all', placement: 2, playerCount: 3, points: 1, opponents: [], participants: [{ name: 'Besi', bot: false }], replayId: null }],
    });
    route('GET', '/api/stats/me', { body: { userId: 'u1', roundsPlayed: 3, roundsWon: 1, matchesWon: 1, currentStreak: 1, bestStreak: 2, dailyStreak: 1, bombsPlayed: 0, updatedAt: '2026-08-19T00:00:00.000Z' } });
  });

  const WINDOWS = [{ width: 852, height: 393 }, { width: 390, height: 844 }];
  it.each((Object.keys(STANDS) as (keyof typeof STANDS)[]).flatMap((name) => WINDOWS.map((window) => [name, window] as const)))('%s, %o', async (name, window) => {
    await setWindow(window);
    const Page = PAGES[name];
    const signedOut = name === 'auth' || name === 'recover' || name === 'profile';
    await renderApp(<Page />, signedOut ? {} : { user: ANA, online: true, connected: true });
    await queriesSettled();
    expect(screen.getAllByTestId(STANDS[name], HIDDEN).length).toBeGreaterThan(0);
    expect(clippedShadows()).toEqual([]);
  });

  it('a room with somebody in it, and the sheet that asks for more', async () => {
    await setWindow(WINDOWS[0]);
    const Page = PAGES.waiting;
    const view = await renderApp(<Page />, { user: ANA, online: true, connected: true });
    await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'u1', players: [{ seatIndex: 0, userId: 'u1', username: 'Ana' }, { seatIndex: 1, userId: 'b', username: 'Besi' }] }));
    expect(view.getAllByLabelText(/Besi/, HIDDEN).length).toBeGreaterThan(0);
    expect(clippedShadows()).toEqual([]);
    await view.socket().deliver('friend:online_list', { onlineIds: ['u2'], lastSeen: {}, social: '0' });
    await fireEvent.press(view.getAllByRole('button', { name: en['room.invite'] })[0]);
    await queriesSettled();
    expect(view.getByText('Dita')).toBeTruthy();
    expect(clippedShadows()).toEqual([]);
  });

  it('a form with a field typed in and every field refused', async () => {
    await setWindow(WINDOWS[0]);
    const refusal = { code: 'USERNAME_TOO_SHORT', params: { min: 3 } };
    route('POST', '/api/auth/register', { status: 400, body: { ...refusal, fields: { username: refusal, email: { code: 'EMAIL_INVALID', params: {} } } } });
    const Page = PAGES.auth;
    await renderApp(<Page />);
    await fireEvent.press(screen.getByRole('tab', { name: en['auth.tabRegister'] }));
    const field = screen.getByLabelText(en['auth.usernameLabel']);
    await fireEvent(field, 'focus');
    expect(clippedShadows()).toEqual([]);
    await fireEvent.changeText(field, 'a!');
    await fireEvent.changeText(screen.getByLabelText(en['auth.emailLabel']), 'nope');
    await fireEvent.changeText(screen.getByLabelText(en['auth.passwordLabel']), 'abc');
    await fireEvent.press(screen.getByRole('button', { name: en['auth.submitRegister'] }));
    expect((await screen.findAllByTestId('field-refused', HIDDEN)).length).toBeGreaterThan(0);
    expect(clippedShadows()).toEqual([]);
  });

  it.each([
    ['the settings', () => <SettingsModal visible onClose={noop} onLeave={noop} />, () => screen.getByLabelText(en['settings.viewHelp'])],
    ["the table's settings", () => <GameSettingsSheet rail={40} topPad={0} bottomPad={0} room={500} scale={1} onClose={noop} onExit={noop} />, () => screen.getAllByRole('adjustable')[0]],
    ['a question', () => <ConfirmDialog request={{ title: 'Leave?', body: 'The match is lost.', confirmLabel: 'Leave', cancelLabel: 'Stay', destructive: true, onConfirm: noop }} onClose={noop} />, () => screen.getByText('Leave?')],
    ['the notes', () => <>{(['done', 'failed', 'waiting'] as const).map((of) => <Note key={of} of={of} onDismiss={noop}>{of}</Note>)}</>, () => screen.getByText('failed')],
    ["a frame's openings", () => <Depth w={184} h={252} />, () => screen.container],
    ['cards, one chosen and one face down', () => <>{[{}, { selected: true }, { faceDown: true }].map((how, i) => <CardView key={i} card={card('A', 'spades')} onActivate={noop} {...how} />)}</>, () => screen.getByTestId('card-box-back', HIDDEN)],
  ])('%s', async (_, ui, stands) => {
    await setWindow(WINDOWS[0]);
    await renderApp(ui(), { user: ANA });
    expect(stands()).toBeTruthy();
    expect(clippedShadows()).toEqual([]);
  });

  it("the lamp's light over the viewer's hand", async () => {
    await setWindow(WINDOWS[0]);
    const row = layoutHandRow({ ids: ['a', 'b', 'c', 'd'], size: handCardSize(1, true, false), roomW: 540, availW: 640, ceiling: 160, raise: 6 });
    const Lit = ({ asked }: { asked: boolean }) => {
      const left = useSharedValue(1);
      const [store] = useState(() => storeOf());
      return <HandLight fan={litFan(row, 6)} left={left} rise={undefined} asked={asked} near={asked} allowed store={store} lit outRef={useRef(null)} />;
    };
    const { rerender } = await render(<View><Lit asked={false} /></View>);
    await rerender(<View><Lit asked /></View>);
    expect(screen.getByTestId('hand-lamplight', HIDDEN)).toBeTruthy();
    expect(clippedShadows()).toEqual([]);
  });

  describe('the table', () => {
    const seat = (i: number, hand: ReturnType<typeof card>[]) => ({ id: `player_${i}`, name: ['Ana', 'Luan', 'Erion', 'Besa'][i], hand, type: i === 0 ? ('human' as const) : ('bot' as const) });
    const hands = [[card('3', 'clubs'), card('A', 'hearts')], [card('K', 'clubs')], [card('K', 'spades'), card('A', 'clubs')], [card('3', 'hearts'), card('K', 'hearts')]];
    const playing = state({ players: hands.map((hand, i) => seat(i, hand)), currentTurnIndex: 0, lastPlayedCombination: { type: 'single', cards: [card('3', 'spades')], strength: 0 }, lastPlayedBy: 1, playedRanks: aThreePlayed() });
    const over = state({ players: hands.map((_, i) => seat(i, [])), currentTurnIndex: 0, roundOver: true, lastPlayedCombination: null, lastPlayedBy: -1, lastMove: { seq: 0, kind: 'deal' }, finishingOrder: ['player_0', 'player_1', 'player_2', 'player_3'], playedRanks: aThreePlayed() });
    const table = (props: Partial<React.ComponentProps<typeof GameTable>>) => (
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable gameState={playing} viewerSeat={0} matchScore={{ scores: { player_0: 22, player_1: 4, player_2: 2, player_3: 1 }, target: 21 }} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} onRoundLanded={noop} {...props} />
      </SafeAreaProvider>
    );
    /** Looked at all along, since much of what a table shows it shows for a moment. */
    const watch = async (ms: number) => {
      const found = new Set<string>();
      for (let t = 0; t < ms; t += 400) {
        for (let k = 0; k < 400; k += 16) await act(async () => void jest.advanceTimersByTime(16));
        clippedShadows().forEach((one) => found.add(one));
      }
      expect([...found]).toEqual([]);
    };
    beforeEach(async () => {
      jest.useFakeTimers();
      await setWindow(WINDOWS[0]);
    });

    it('in play, with a card chosen and the standings open', async () => {
      await render(table({}));
      await watch(2_000);
      expect(screen.getAllByTestId('seat-ring', HIDDEN).length).toBeGreaterThan(0);
      const mine = screen.getByTestId('hand-card-A_hearts', HIDDEN);
      await touch(within(mine).getAllByRole('button', HIDDEN)[0]);
      await fireEvent.press(within(mine).getAllByRole('button', HIDDEN)[0]);
      await fireEvent.press(screen.getByTestId('score-pill', HIDDEN));
      await watch(1_200);
    });

    const points = { player_0: 3, player_1: 2, player_2: 1, player_3: 0 };
    it.each([
      ['a round', { roundResult: { onContinue: noop } }, 'podium-portrait'],
      ['a match', { matchOver: true, matchActions: { onHome: noop, again: { onPress: noop, testID: 'btn-new-match' } } }, 'btn-new-match'],
    ] as const)('at the end of %s', async (_, props, shows) => {
      await render(table({ gameState: over, placementPoints: points, ...(props as object) }));
      await watch(9_000);
      expect(screen.getAllByTestId(shows, HIDDEN).length).toBeGreaterThan(0);
    });
  });
});
