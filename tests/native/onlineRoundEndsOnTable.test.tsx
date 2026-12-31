// tests/native/onlineRoundEndsOnTable.test.tsx — online, a round ends on the table: no results
// overlay, the score pill holds open with the next-round vote at its foot, and the next deal closes it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { getAnimatedStyle } from './harness/animatedStyle';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setMotionPreference } from '@/lib/accessibility';
import { SETTINGS_KEY } from '@/lib/storageKeys';
import type { GameState, Player } from '@/lib/game/gameEngine';
import { Hold } from '@/lib/tokens';
import { ROUND_BACK, roundEndingOnsets } from '@/lib/timeline/roundEnding';
import { t } from '@/lib/i18n';
import { positionLabel } from '@/lib/placement';
import { aThreePlayed, state } from '../support/game';
import { renderApp } from './harness/renderApp';
import { roundOver, wire } from './harness/wire';

const seat = (i: number): Player => ({ id: `player_${i}`, name: `P${i}`, hand: [], type: i === 0 ? 'human' : 'bot' });
const ENDED: GameState = state({
  players: [0, 1, 2, 3].map(seat),
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: true,
  finishingOrder: ['player_0', 'player_1', 'player_2', 'player_3'],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: 'deal' },
});
const DEALT: GameState = state({ ...ENDED, roundOver: false, finishingOrder: [], openingCard: null });
const POINTS = { player_0: 3, player_1: 1, player_2: 0, player_3: 0 };
const TOTALS = { player_0: 10, player_1: 4, player_2: 2, player_3: 1 };

jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() } }));
jest.mock('expo-router/react-navigation', () => ({ ...jest.requireActual<object>('expo-router/react-navigation'), usePreventRemove: () => {} }));

const OnlineGameScreen = (require('@/app/(online)/game') as { default: React.ComponentType }).default;
const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 34, bottom: 0 } };
const HIDDEN = { includeHiddenElements: true };
const { close, settled } = roundEndingOnsets(4);
const screenNow = () => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <OnlineGameScreen />
  </SafeAreaProvider>
);
const advance = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
const podiumUp = () => screen.queryByTestId('round-podium', HIDDEN) !== null;
const pillOpen = () => getAnimatedStyle(screen.getByTestId('score-pill-panel', HIDDEN)).display === 'flex';
const voteShown = () => getAnimatedStyle(screen.getByTestId('round-vote', HIDDEN)).display === 'flex';
const voteButton = () => screen.queryByRole('button', { name: t('roundOverOverlay.nextRoundA11yLabel'), ...HIDDEN });
const overlayLeave = () => screen.queryByTestId('btn-home', HIDDEN);

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(async () => {
  jest.useRealTimers();
  setMotionPreference('system');
  await AsyncStorage.removeItem(SETTINGS_KEY);
});

type View = Awaited<ReturnType<typeof renderApp>>;
const sends = (view: View, next: GameState) => view.socket().deliver('game:state', wire(next, 0), () => {});
const scores = (view: View, ended: GameState, points: Record<string, number>) =>
  view.socket().deliver('game:round_over', roundOver(ended, points, { totals: TOTALS }));

/** Alice's table at `ended`, scored with `points` unless the score has not arrived yet. */
const mount = async (ui: React.ReactElement, { ended = ENDED, points = POINTS as Record<string, number> | null } = {}) => {
  const view = await renderApp(ui, { user: { id: 'alice', username: 'Alice' }, online: true, connected: true });
  await sends(view, ended);
  if (points) await scores(view, ended, points);
  view.socket().reset();
  return view;
};

describe('a round ending online', () => {
  it('holds the players on the podium with the vote under them, no overlay, until the next deal', async () => {
    const view = await mount(screenNow());
    await advance(close + settled);
    expect(overlayLeave()).toBeNull();
    expect(podiumUp()).toBe(true);
    expect(pillOpen()).toBe(false);
    expect(voteShown()).toBe(true);
    expect(within(screen.getByTestId('round-vote', HIDDEN)).getAllByTestId('ready-mark-open', HIDDEN).length).toBe(4);

    await fireEvent.press(voteButton()!);
    expect(view.socket().sentAs('game:rematch_vote')).toHaveLength(1);

    await view.socket().deliver('game:vote_state', { votes: ['alice'], total: 4 });
    expect(screen.getAllByText(t('roundOverOverlay.nextRoundWaiting', { count: 1, total: 4 }), HIDDEN).length).toBeGreaterThan(0);
    expect(podiumUp()).toBe(true);

    await sends(view, DEALT);
    await advance(settled);
    expect(podiumUp()).toBe(false);
    expect(screen.queryByTestId('round-vote', HIDDEN)).toBeNull();
    await view.unmount();
  });

  it('says no place in the points beside the menu before the first points are counted, then the place come to', async () => {
    const view = await mount(screenNow(), { ended: { ...ENDED, finishingOrder: ['player_1', 'player_2', 'player_3', 'player_0'] }, points: null });
    await view.socket().deliver('game:round_over', roundOver(ENDED, { player_1: 3, player_2: 2, player_3: 1 }));
    const place = (n: number) => screen.queryAllByText(t('scorePill.place', { position: positionLabel(n, t) }), HIDDEN).length;
    for (let ms = 0; ms < settled; ms += 50) {
      expect(place(1)).toBe(0);
      await advance(50);
    }
    expect(place(4)).toBeGreaterThan(0);
    await view.unmount();
  });

  it('strikes each new medal once, by name, after the podium has landed, and lets the vote go on', async () => {
    const view = await mount(screenNow());
    const unlocks = (...achievementIds: string[]) => view.socket().deliver('game:achievements_unlocked', { achievementIds });
    const struck = () => screen.queryAllByTestId('medal-won', HIDDEN).length;
    const name = () => screen.queryByTestId('medal-won-name', HIDDEN)?.props.children;
    const spoken = () => screen.getByTestId('medals-won-status', HIDDEN).props.accessibilityLabel;
    const all = `${t('gameTable.medalsWon_other', { count: 2 })}: ${t('achievements.firstWin.name')}, ${t('achievements.purist.name')}`;
    await unlocks('first_win', 'a_goal_of_tomorrow', 'purist');
    await advance(close - 100);
    expect(struck()).toBe(0);
    expect(spoken()).toBe('');

    await advance(200);
    await advance(1);
    expect([struck(), name()]).toEqual([1, t('achievements.firstWin.name')]);
    expect(spoken()).toBe(all);
    expect(voteShown()).toBe(true);
    await fireEvent.press(voteButton()!);
    expect(view.socket().sentAs('game:rematch_vote')).toHaveLength(1);
    await advance(Hold.reveal);
    expect([struck(), name()]).toEqual([2, t('achievements.purist.name')]);

    // A rejoin at the results is told the same again.
    await sends(view, ENDED);
    await scores(view, ENDED, POINTS);
    await unlocks('first_win', 'purist');
    await advance(Hold.reveal * 2);
    expect([struck(), name()]).toEqual([2, t('achievements.purist.name')]);

    await sends(view, DEALT);
    await advance(settled);
    await sends(view, ENDED);
    await scores(view, ENDED, POINTS);
    await advance(close + settled);
    await advance(1);
    expect(podiumUp()).toBe(true);
    expect(struck()).toBe(0);
    await view.unmount();
  });

  it("drops a round's medals at a later round's result, though no live state came between", async () => {
    const view = await mount(screenNow(), { ended: { ...ENDED, dealtAt: 1 } });
    await view.socket().deliver('game:achievements_unlocked', { achievementIds: ['first_win', 'purist'] });
    await advance(close + settled);
    await advance(1);
    await advance(Hold.reveal);
    expect(screen.queryAllByTestId('medal-won', HIDDEN)).toHaveLength(2);

    // One batch, as a rejoin's answers can land.
    await act(async () => {
      view.socket().serverEmit('game:state', wire({ ...ENDED, dealtAt: 2 }, 0), () => {});
      view.socket().serverEmit('game:round_over', roundOver(ENDED, POINTS, { totals: TOTALS }));
      view.socket().serverEmit('game:achievements_unlocked', { achievementIds: ['bombardier'] });
    });
    await advance(close + settled);
    await advance(1);
    expect(screen.getByTestId('medals-won-status', HIDDEN).props.accessibilityLabel).toBe(`${t('gameTable.medalsWon_one')}: ${t('achievements.bombardier.name')}`);
    expect(screen.queryAllByTestId('medal-won', HIDDEN)).toHaveLength(1);
    await view.unmount();
  });

  it('strikes a medal beside the board of a match it ended', async () => {
    const view = await mount(screenNow(), { points: null });
    await view.socket().deliver('game:round_over', roundOver(ENDED, POINTS, { totals: TOTALS, matchOver: true, matchWinnerIds: ['player_0'] }));
    await view.socket().deliver('game:achievements_unlocked', { achievementIds: ['match_champion'] });
    await advance(5_000);
    await advance(1);
    expect(overlayLeave()).not.toBeNull();
    expect(screen.getByTestId('medal-won-name', HIDDEN).props.children).toBe(t('achievements.matchChampion.name'));

    // A note is said in the medal's place.
    await view.socket().deliver('game:notification', { type: 'game_info', code: 'PLAYER_LEFT_ABANDONED', params: { username: 'P1' } });
    await advance(1);
    expect(screen.queryByTestId('medal-won', HIDDEN)).toBeNull();
    await view.unmount();
  });

  it('shows a watcher the podium and no key: they hold no vote', async () => {
    const view = await renderApp(screenNow(), { user: { id: 'alice', username: 'Alice' }, online: true, connected: true });
    await view.socket().deliver('game:state', wire(ENDED, null), () => {});
    await scores(view, ENDED, POINTS);
    await advance(close + settled);
    expect(podiumUp()).toBe(true);
    expect(voteButton()).toBeNull();
    await view.socket().deliver('game:round_over', roundOver(ENDED, POINTS, { totals: TOTALS, matchOver: true, matchWinnerIds: ['player_0'] }));
    await advance(5_000);
    expect(overlayLeave()).not.toBeNull();
    expect(screen.queryByTestId('btn-rivincita', HIDDEN)).toBeNull();
    expect(screen.queryByText(t('result.tableStops'), HIDDEN)).toBeNull();
    await view.unmount();
  });

  it.each([
    ['a watcher', null],
    ['a player', 0],
  ])('takes the result back at once for %s where everybody votes before it is up, and never opens the points', async (_who, seat) => {
    const view = await renderApp(screenNow(), { user: { id: 'alice', username: 'Alice' }, online: true, connected: true });
    await view.socket().deliver('game:state', wire(ENDED, seat), () => {});
    await scores(view, ENDED, POINTS);
    await advance(950);
    expect(podiumUp()).toBe(true);
    await view.socket().deliver('game:state', wire(DEALT, seat), () => {});
    for (let ms = 0; ms < ROUND_BACK.ms + 64; ms += 16) {
      expect(pillOpen()).toBe(false);
      await advance(16);
    }
    expect(podiumUp()).toBe(false);
    await view.unmount();
  });

  it('never opens the points as a result that has been read makes way', async () => {
    const view = await mount(screenNow());
    await advance(close + settled);
    await sends(view, DEALT);
    for (let ms = 0; ms < settled; ms += 50) {
      expect(pillOpen()).toBe(false);
      await advance(50);
    }
    await view.unmount();
  });

  it('under reduced motion, the next deal clears the held podium at once', async () => {
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ motion: 'on' }));
    const view = await mount(screenNow());
    await advance(close + settled);
    expect(podiumUp()).toBe(true);

    await sends(view, DEALT);
    await advance(16);
    expect(podiumUp()).toBe(false);
    await view.unmount();
  });

  it("waits for this round's placement points before anybody leaves their seat", async () => {
    const view = await mount(screenNow(), { points: null });
    await advance(close + settled);
    expect(overlayLeave()).toBeNull();
    expect(podiumUp()).toBe(false);

    await scores(view, ENDED, POINTS);
    await advance(close);
    expect(podiumUp()).toBe(true);
    await view.unmount();
  });

  it("decides a teams round's outcome on its own placement points, never the last round's", async () => {
    const teamOf = (i: number) => (i === 0 || i === 3 ? 'A' : 'B');
    const teamsEnded: GameState = {
      ...ENDED,
      gameMode: 'teams',
      players: [0, 1, 2, 3].map((i) => ({ ...seat(i), team: teamOf(i) })),
      finishingOrder: ['player_0', 'player_3', 'player_1', 'player_2'],
      lastPlayedCombination: { type: 'single', cards: [{ id: 'K_clubs', rank: 'K', suit: 'clubs', isJoker: false }], strength: 13 },
      lastPlayedBy: 3,
    };
    const lit = () => screen.queryAllByTestId('pile-card-lit', { includeHiddenElements: true }).length;
    // The last round's points stay with the match while the next round is dealt and played out.
    const view = await mount(screenNow(), { ended: teamsEnded, points: { player_0: 2, player_3: 1, player_1: 2, player_2: 1 } });
    await sends(view, { ...teamsEnded, roundOver: false, finishingOrder: [], openingCard: null });
    await sends(view, teamsEnded);
    await advance(close + settled);
    expect(lit()).toBe(0);

    await scores(view, teamsEnded, { player_0: 3, player_3: 2, player_1: 1, player_2: 0 });
    await advance(close + settled);
    expect(lit()).toBe(1);
    await view.unmount();
  });
});
