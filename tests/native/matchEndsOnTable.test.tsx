// tests/native/matchEndsOnTable.test.tsx — the last round of a match ends on the felt, offline
// and online: no route change; its room closes over the table with the winner, the standings and
// both actions; a tap during the ending, or reduced motion, jumps to the settled board.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { getAnimatedStyle } from './harness/animatedStyle';
import { touch } from './harness/touch';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setMotionPreference } from '@/lib/accessibility';
import { SETTINGS_KEY } from '@/lib/storageKeys';
import type { GameState, MatchLength, Player } from '@/lib/game/gameEngine';
import { DEAL_GATE_OFFSET_MS } from '@/lib/timeline/dealTimeline';
import { MATCH_BACK, matchEndingOnsets } from '@/lib/timeline/matchEnding';
import { t, tn } from '@/lib/i18n';
import { positionLabel } from '@/lib/placement';
import { Motion, Layer } from '@/lib/theme';
import { StyleSheet } from 'react-native';
import { aThreePlayed, state } from '../support/game';
import { useGameTable } from '@/context/GameContext';
import { offlineSave, renderAppHook } from './harness/renderApp';
import { room, roundOver, wire } from './harness/wire';
import type { FakeSocket } from './mocks/socketIo';

const seat = (i: number): Player => ({ id: `player_${i}`, name: ['Ana', 'Luan', 'Erion', 'Besa'][i], hand: [], type: i === 0 ? 'human' : 'bot' });
const ENDED: GameState = state({
  players: [0, 1, 2, 3].map(seat),
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: true,
  finishingOrder: ['player_1', 'player_0', 'player_2', 'player_3'],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: 'deal' },
});
const SCORES = { player_0: 12, player_1: 22, player_2: 6, player_3: 3 };
const ROUND = { player_0: 1, player_1: 3, player_2: 0, player_3: 0 };

jest.mock('expo-store-review', () => ({ isAvailableAsync: jest.fn(async () => true), requestReview: jest.fn(async () => {}) }));
jest.mock('expo-router', () => ({ router: { replace: jest.fn(), dismissTo: jest.fn(), push: jest.fn(), back: jest.fn() } }));

/** Luan and Erion are out, Luan first; Ana's last card ends the round, and Luan's 20 points end the match. */
const LAST_CARD = { id: '3_spades', rank: '3', suit: 'spades', isJoker: false } as const;
const ENDING: GameState = state({
  ...ENDED,
  players: [
    { ...seat(0), hand: [LAST_CARD] },
    seat(1),
    seat(2),
    { ...seat(3), hand: [{ id: '4_spades', rank: '4', suit: 'spades', isJoker: false }] },
  ],
  roundOver: false,
  finishingOrder: ['player_1', 'player_2'],
});

/** The server's word on the last round, which `over` sets for the viewer `alice`. */
const lastRound = (over: { ratingDeltas?: Record<string, number>; ratingsAfter?: Record<string, { rating: number; rounds: number; matchDelta?: number }>; roundsPlayed?: number; recorded?: boolean; matchContinues?: boolean } = {}) =>
  roundOver(ENDED, ROUND, {
    totals: SCORES,
    roundsPlayed: 6,
    matchOver: true,
    matchWinnerIds: ['player_1'],
    matchContinues: true,
    ...over,
  });

const OfflineGameScreen = (require('@/app/game') as { default: React.ComponentType }).default;
jest.mock('expo-router/react-navigation', () => ({ ...jest.requireActual<object>('expo-router/react-navigation'), usePreventRemove: () => {} }));

const OnlineGameScreen = (require('@/app/(online)/game') as { default: React.ComponentType }).default;
const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 34, bottom: 0 } };
const HIDDEN = { includeHiddenElements: true };
const { room: closing, settled } = matchEndingOnsets(4);
/** `ms` of frames: a flight's clock runs on frame callbacks, which one long jump skips. */
const BOARD_FADES = Motion.duration.tap + 16;
const advance = async (ms: number) => {
  for (let t = 0; t < ms; t += 16) await act(async () => void jest.advanceTimersByTime(Math.min(16, ms - t)));
};
type Screen = 'offline' | 'online';
/** Past the deal of the saved table, so the last card is thrown onto a table at rest. */
const DEALT = 3_000;
/** The flight of Ana's last card: the ending's onsets count from its landing, as online they count from the finished table. */
const THROWN = 332;
let live: FakeSocket;

/**
 * The table the match ends on. Offline, Ana has played the last card of a saved match; online, the server
 * sends the finished table and then its word on the round, unless `scored` is false. `served` stands the
 * online table's word up offline too, so an offline screen that showed it would be seen.
 */
const mount = async (
  where: Screen,
  { round = lastRound(), scored = true, served = where === 'online', table = ENDED, length = 'match', saved = ENDING, scores = { player_0: 11, player_1: 20, player_2: 6, player_3: 3 } }: { round?: ReturnType<typeof lastRound>; scored?: boolean; served?: boolean; table?: GameState; length?: MatchLength; saved?: GameState; scores?: Record<string, number> } = {}
) => {
  const Screen = where === 'offline' ? OfflineGameScreen : OnlineGameScreen;
  const view = await renderAppHook(useGameTable, {
    user: { id: 'alice', username: 'Alice' },
    online: served,
    connected: served,
    offline: where === 'offline' ? offlineSave(saved, { length, target: 21, scores }) : undefined,
    wrap: (probe) => (
      <SafeAreaProvider initialMetrics={METRICS}>
        {probe}
        <Screen />
      </SafeAreaProvider>
    ),
  });
  if (where === 'offline') {
    await advance(DEALT);
    await act(async () => void view.result.current.playCards([LAST_CARD.id]));
    await advance(THROWN);
  }
  if (served) {
    live = view.socket();
    live.reset();
    await live.deliver('game:state', wire(table, 0), () => {});
    if (scored) await live.deliver('game:round_over', round);
  }
  return view;
};
const pressable = (testID: string) => {
  const button = screen.queryByTestId(testID, HIDDEN);
  return button !== null && button.props.accessibilityState?.disabled !== true;
};
/** How much of the table is hidden by its room's wall: none before that begins to stand up, all once it is a room. */
const wallSeen = () => (getAnimatedStyle(screen.getByTestId('wall', HIDDEN)) as { opacity: number }).opacity;
/** How visible `testID` is, every ancestor's fade counted. */
const seen = (testID: string) => {
  let opacity = 1;
  for (let node: ReturnType<typeof screen.getByTestId> | null = screen.getByTestId(testID, HIDDEN); node; node = node.parent) {
    opacity *= Number(getAnimatedStyle(node).opacity ?? 1);
  }
  return opacity;
};
const tap = () => touch(screen.getByTestId('pile-area', HIDDEN));

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(async () => {
  jest.useRealTimers();
  setMotionPreference('system');
  await AsyncStorage.removeItem(SETTINGS_KEY);
});

describe.each<[Screen, string]>([
  ['offline', 'btn-new-match'],
  ['online', 'btn-rivincita'],
])('a match ending %s', (where, againID) => {
  it('stays on the table and settles on the board with the winner and both actions', async () => {
    const view = await mount(where);
    // Its points against the target are on the pill while the table is still seen.
    expect(screen.getByTestId('score-pill-total', HIDDEN)).toBeTruthy();
    expect(seen('score-pill-plate')).toBe(1);
    await advance(closing - 100);
    expect(wallSeen()).toBe(0);
    expect(pressable(againID)).toBe(false);

    await advance(settled);
    expect(router.dismissTo).not.toHaveBeenCalled();
    expect(screen.getByTestId('match-winner-name', HIDDEN)).toHaveTextContent('Luan');
    expect(screen.getAllByTestId('match-winner', HIDDEN)).toHaveLength(1);
    expect(screen.getAllByTestId('match-player', HIDDEN)).toHaveLength(3);
    expect(screen.getByTestId('match-title', HIDDEN)).toHaveTextContent('2nd place');
    const totals = screen.getAllByTestId('match-row', HIDDEN).map((row) => Number(within(row).getAllByText(/^\d+$/, HIDDEN).at(-1)!.props.children));
    expect(totals).toEqual(where === 'online' ? [22, 12, 6, 3] : [23, 12, 8, 3]);
    expect(wallSeen()).toBe(1);
    // The viewer's own win has these, and this one is Luan's.
    expect(screen.queryByTestId('winner-glint', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('match-won-word', HIDDEN)).toBeNull();
    expect(screen.getByTestId('score-pill', HIDDEN).props.accessibilityState.disabled).toBe(true);
    expect(pressable('btn-home')).toBe(true);
    expect(pressable(againID)).toBe(true);
    await view.unmount();
  });

  it('a tap during the ending jumps to the settled board, whose Home leaves an offline table', async () => {
    const view = await mount(where);
    await advance(closing - 300);
    expect(pressable(againID)).toBe(false);
    await tap();
    await advance(16);
    expect(pressable(againID)).toBe(true);
    expect(wallSeen()).toBe(1);
    if (where === 'offline') {
      await fireEvent.press(screen.getByTestId('btn-home', HIDDEN));
      // The board fades before its table is left.
      await advance(BOARD_FADES);
      expect(view.result.current.gameState).toBeNull();
      expect(router.dismissTo).toHaveBeenCalledWith('/');
    }
    await view.unmount();
  });

  it('under reduced motion, the board is settled at once', async () => {
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ motion: 'on' }));
    const view = await mount(where);
    await advance(16);
    expect(pressable(againID)).toBe(true);
    expect(screen.getByTestId('match-winner-name', HIDDEN)).toHaveTextContent('Luan');
    await view.unmount();
  });
});

it('a single match shows no points against a target on its pill', async () => {
  const view = await mount('offline', { length: 'single' });
  expect(screen.queryByTestId('score-pill-total', HIDDEN)).toBeNull();
  await view.unmount();
});

describe('New match on the board', () => {
  it('starts a new match offline, with no route change: the room lies down into its table, dealt onto only then', async () => {
    const view = await mount('offline');
    await advance(settled + 100);
    expect(wallSeen()).toBe(1);
    await fireEvent.press(screen.getByTestId('btn-new-match', HIDDEN));
    expect(view.result.current.match).toMatchObject({ over: false, rounds: [] });
    expect(view.result.current.gameState?.roundOver).toBe(false);
    expect(router.dismissTo).not.toHaveBeenCalled();
    await advance(64);
    expect(wallSeen()).toBe(1);
    const dealt = () => screen.queryAllByTestId('dealt-back', HIDDEN).some((back) => getAnimatedStyle(back as never).opacity !== 0);
    let flewAt = 64;
    for (; !dealt() && flewAt < DEALT; flewAt += 16) await advance(16);
    expect(flewAt).toBeGreaterThanOrEqual(DEAL_GATE_OFFSET_MS);
    expect(flewAt).toBeLessThan(DEALT);
    await advance(MATCH_BACK.ms);
    expect(screen.queryByTestId('match-room', HIDDEN)).toBeNull();
    await view.unmount();
  });

  it('sends the rematch vote online, shows its count, withdraws it from the same key, and shows a refusal over the board', async () => {
    const view = await mount('online');
    await advance(settled + 100);
    await fireEvent.press(screen.getByTestId('btn-rivincita', HIDDEN));
    expect(live.sentAs('game:rematch_vote').map((v) => v.wants)).toEqual([true]);

    await live.deliver('game:vote_state', { votes: ['alice'], total: 4 });
    expect(screen.getAllByText(t('roundOverOverlay.nextRoundWaiting', { count: 1, total: 4 }), HIDDEN).length).toBe(1);
    expect(pressable('btn-rivincita')).toBe(true);

    await fireEvent.press(screen.getByTestId('btn-rivincita', HIDDEN));
    expect(live.sentAs('game:rematch_vote').map((v) => v.wants)).toEqual([true, false]);
    await live.deliver('game:vote_state', { votes: [], total: 4 });
    expect(screen.getAllByText(t('result.newMatch'), HIDDEN).length).toBe(1);
    expect(screen.queryByTestId('board-vote-check', HIDDEN)).toBeNull();

    await live.deliver('game:error', { code: 'REMATCH_DECLINED', message: 'Rematch declined' });
    const toast = screen.getByText(t('server.REMATCH_DECLINED'), HIDDEN);
    let slot = toast.parent;
    while (slot && StyleSheet.flatten(slot.props.style)?.position !== 'absolute') slot = slot.parent;
    expect(StyleSheet.flatten(slot!.props.style).zIndex).toBeGreaterThan(Layer.moment);
    await view.unmount();
  });
});

describe('a match the table agreed to end', () => {
  const STANDING = { player_0: 7, player_1: 9, player_2: 4, player_3: 2 };
  const closed = () =>
    roundOver({ ...ENDED, finishingOrder: [] }, {}, {
      totals: STANDING,
      matchOver: true,
      matchContinues: false,
      recorded: false,
    });
  const litSeats = () =>
    screen.getAllByTestId('seat-ring', HIDDEN).filter((ring) => ring.props.dataSet?.seatLit === 'true').length;

  it.each([
    ['with nobody out', 0, 1],
    ['after two seats went out', 2, 3],
  ])('shows the board as the last round left it, %s, with nobody on move and Home', async (_, out, turn) => {
    const finishingOrder = ENDING.finishingOrder.slice(0, out);
    const view = await mount('online', { scored: false, table: state({ ...ENDING, finishingOrder, currentTurnIndex: turn, roundOver: true }) });
    await live.deliver('game:round_over', closed());
    await advance(settled + 100);

    expect(screen.getByTestId('match-said', HIDDEN).props.accessibilityLabel).toContain(t('result.matchOverTitle'));
    expect(screen.queryByTestId('match-winner-name', HIDDEN)).toBeNull();
    expect(screen.getAllByTestId('match-row', HIDDEN).length).toBe(4);
    expect(screen.getByTestId('match-said', HIDDEN).props.accessibilityLabel).toContain(
      tn('scorePill.a11yRow', 9, { position: positionLabel(1, t), name: 'Luan' })
    );
    expect(litSeats()).toBe(0);
    expect(screen.getByText(t('result.tableStops'), HIDDEN)).toBeTruthy();
    expect(pressable('btn-home')).toBe(true);
    await view.unmount();
  });
});

describe('the last opponent walking out once a round has been counted', () => {
  const PAIR = [seat(0), { ...seat(1), type: 'human' as const }].map((p, i) => ({ ...p, hand: [{ id: `${i + 5}_spades`, rank: `${i + 5}` as '5', suit: 'spades' as const, isJoker: false }] }));
  const DEALT = state({ ...ENDED, players: PAIR, roundOver: false, finishingOrder: [], currentTurnIndex: 1 });
  const CONCEDED = state({ ...DEALT, roundOver: true, finishingOrder: ['player_0', 'player_1'] });
  const OWED: GameState = { ...DEALT, exchangePhase: { kind: 'open', winnerIdx: 0, loserIdx: 1, cardFromLoser: PAIR[0].hand[0] } };
  const walksOut = async (over: { matchOver?: boolean; matchWinnerIds?: string[] } = {}) => {
    await live.deliver('game:player_left', { userId: 'dita', username: 'Luan', seatIndex: 1 });
    await live.deliver('game:round_over', roundOver(CONCEDED, { player_0: 1 }, { totals: { player_0: 3, player_1: 1 }, roundsPlayed: 3, ...over }));
    await advance(settled + 100);
  };
  const mountPair = async (table: GameState) => {
    const view = await mount('online', { scored: false, table });
    await live.deliver('game:match_state', { target: 7, length: 'match', roundsPlayed: 2, scores: { player_0: 2, player_1: 1 } });
    return view;
  };

  it.each([
    ['with nothing owed', DEALT, false],
    ['with a card still owed', OWED, false],
    ['after the server has sent the round as over', DEALT, true],
  ])('ends the match on the board, %s, with the points and the way home', async (_, table, served) => {
    const view = await mountPair(table);
    if (served) await live.deliver('game:state', wire(CONCEDED, 0), () => {});
    await walksOut();
    expect(screen.getAllByTestId('match-row', HIDDEN).length).toBe(2);
    expect(screen.getByText(t('result.tableStops'), HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('btn-rivincita', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('btn-next-round', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('exchange-prompt', HIDDEN)).toBeNull();
    expect(pressable('btn-home')).toBe(true);
    await fireEvent.press(screen.getByTestId('btn-home', HIDDEN));
    // The board fades before its table is left.
    await advance(BOARD_FADES);
    expect(live.sentAs('room:leave')).toHaveLength(1);
    await view.unmount();
  });

  it('offers no rematch at a table that is closed, though the round won the match', async () => {
    const view = await mountPair(DEALT);
    await walksOut({ matchOver: true, matchWinnerIds: ['player_0'] });
    expect(screen.getByTestId('match-won-word', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('btn-rivincita', HIDDEN)).toBeNull();
    await view.unmount();
  });
});

describe("the viewer's own win", () => {
  it('stamps its moulded words, keeps them spoken, glints across the frame, and says them plainly while their picture is not had', async () => {
    const round = roundOver(ENDED, ROUND, { totals: { ...SCORES, player_0: 23 }, roundsPlayed: 6, matchOver: true, matchWinnerIds: ['player_0'], matchContinues: true });
    const view = await mount('online', { round });
    await advance(settled + 100);
    expect(screen.getByTestId('match-won-word', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('match-title', HIDDEN)).toBeNull();
    expect(screen.getByTestId('match-said', HIDDEN).props.accessibilityLabel).toContain(t('matchBoard.youWon'));
    expect(screen.getByTestId('winner-glint', HIDDEN)).toBeTruthy();

    await act(async () => void fireEvent(screen.getByTestId('match-won-word', HIDDEN), 'error'));
    expect(screen.getByTestId('match-title', HIDDEN)).toHaveTextContent(t('matchBoard.youWon'));
    // The picture is asked for again.
    await advance(1500);
    await act(async () => void fireEvent(screen.getByTestId('match-won-word', HIDDEN), 'load'));
    expect(screen.queryByTestId('match-title', HIDDEN)).toBeNull();
    await view.unmount();
  });
});

describe('the viewer rating under the winner', () => {
  const spoken = () => screen.getByTestId('match-said', HIDDEN).props.accessibilityLabel as string;
  const has = (text: string | RegExp) => screen.queryByText(text, HIDDEN) !== null;
  const UNRECORDED = 'room.botsUnrecordedNote';

  /**
   * One board hears each round in turn: a table mounted for each is most of this file's time. Each round
   * differs from the one before it in what it asks for, so a board still showing that one fails.
   */
  const hears = async (rounds: [round: ReturnType<typeof lastRound>, reads: () => void][]) => {
    for (const [round, reads] of rounds) {
      await live.deliver('game:round_over', round);
      await advance(settled + 100);
      expect(screen.getByTestId('match-winner-name', HIDDEN)).toHaveTextContent('Luan');
      reads();
    }
  };

  it('waits for the placement points, then shows what the server said of the round: a ranked delta, a rating alone, a delta alone, one not recorded, one closed unscored', async () => {
    const view = await mount('online', { scored: false });
    await advance(settled + 100);
    expect(screen.queryByTestId('btn-home', HIDDEN)).toBeNull();
    await hears([
      [
        lastRound({
          ratingDeltas: { alice: -8, luan: 14 },
          ratingsAfter: { alice: { rating: 1192, rounds: 3, matchDelta: -31 }, luan: { rating: 1214, rounds: 9 } },
        }),
        () => {
          expect(pressable('btn-home')).toBe(true);
          expect(spoken()).toContain(t('matchBoard.ratingLabel'));
          expect(screen.getByTestId('match-rating-delta', HIDDEN)).toHaveTextContent('−31');
          expect(screen.getByTestId('match-rating', HIDDEN)).toHaveTextContent('1192', { exact: false });
          expect(has(t('matchBoard.provisional_other', { count: 2 }))).toBe(true);
          expect(has(t(UNRECORDED))).toBe(false);
          expect(spoken()).toContain(t('matchBoard.ratingSpoken', { delta: '−31', rating: 1192 }));
        },
      ],
      [
        // Only the last round of several is known.
        lastRound({ ratingDeltas: { alice: -8 }, ratingsAfter: { alice: { rating: 1193, rounds: 9 } } }),
        () => {
          expect(screen.queryByTestId('match-rating-delta', HIDDEN)).toBeNull();
          expect(screen.getByTestId('match-rating', HIDDEN)).toHaveTextContent('1193', { exact: false });
          expect(spoken()).toContain('1193');
        },
      ],
      [
        // A one-round match, whose rating did not come with it.
        lastRound({ roundsPlayed: 1, ratingDeltas: { alice: 14 } }),
        () => {
          expect(screen.getByTestId('match-rating-delta', HIDDEN)).toHaveTextContent('+14');
          expect(has(/provvisorio|provisional/i)).toBe(false);
        },
      ],
      [
        lastRound({ recorded: false }),
        () => {
          expect(has(t(UNRECORDED))).toBe(true);
          expect(screen.queryByTestId('match-rating-delta', HIDDEN)).toBeNull();
          expect(spoken()).toContain(t(UNRECORDED));
        },
      ],
      [lastRound({ recorded: false, matchContinues: false }), () => expect(has(t(UNRECORDED))).toBe(false)],
    ]);
    await view.unmount();
  });

  it('says of a match only what holds: whether it counts for them, and whether it was recorded', async () => {
    // Each match dealt here plays its ending again, and none of it is read.
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ motion: 'on' }));
    const view = await mount('online', { scored: false });
    const notes = ['matchBoard.notRanked', UNRECORDED] as const;
    for (const [match, over, rankedFor, round, key] of [
      ['one whose server does not say', { autoStart: true }, undefined, lastRound({}), null],
      ['a quick match that does not count for them', { autoStart: true }, ['luan'], lastRound({}), 'matchBoard.notRanked'],
      ['one that counts, its results still to be written', { autoStart: true }, ['alice', 'luan'], lastRound({}), null],
      ['one that does not count and was not recorded either', { autoStart: true }, [], lastRound({ recorded: false }), UNRECORDED],
      ['a room a player opened', { autoStart: false }, [], lastRound({}), null],
    ] as const) {
      // The lobby promised otherwise: what the match was dealt on is what stands.
      await act(async () => {
        await live.deliver('room:state', room({ status: 'in_progress', rankedFor: rankedFor && ['alice', 'luan'], ...over }));
        await live.deliver('game:match_state', { target: 21, length: 'match', roundsPlayed: 0, scores: {}, rankedFor: rankedFor && [...rankedFor] });
        await live.deliver('room:state', room({ status: 'in_progress', ...over }));
      });
      await hears([
        [
          round,
          () => {
            expect({ match, shown: notes.filter((note) => has(t(note))) }).toEqual({ match, shown: key ? [key] : [] });
            expect({ match, said: notes.filter((note) => spoken().includes(t(note))) }).toEqual({ match, said: key ? [key] : [] });
            expect(screen.queryByTestId('match-rating-delta', HIDDEN)).toBeNull();
          },
        ],
      ]);
    }
    await view.unmount();
  });

  it('shows neither on an offline table, with a rated or an unrecorded online round standing', async () => {
    const view = await mount('offline', { scored: false, served: true });
    const neither = () => {
      expect(screen.queryByTestId('match-rating', HIDDEN)).toBeNull();
      expect(has(t(UNRECORDED))).toBe(false);
    };
    await hears([
      [lastRound({ ratingDeltas: { alice: 14 }, ratingsAfter: { alice: { rating: 1014, rounds: 9, matchDelta: 14 } } }), neither],
      [lastRound({ recorded: false }), neither],
    ]);
    await view.unmount();
  });
});

describe('the rating prompt', () => {
  const { requestReview } = require('expo-store-review') as { requestReview: jest.Mock };
  const ANA_AHEAD = { player_0: 20, player_1: 11, player_2: 6, player_3: 3 };
  const anaWins = roundOver(ENDED, ROUND, { totals: { ...SCORES, player_0: 23 }, roundsPlayed: 6, matchOver: true, matchWinnerIds: ['player_0'], matchContinues: true });

  it.each<[Screen, Parameters<typeof mount>[1]]>([
    ['offline', { scores: ANA_AHEAD }],
    ['online', { round: anaWins }],
  ])('is asked for once, %s, after the won match has settled on its board', async (where, won) => {
    const view = await mount(where, won);
    await advance(closing - 400);
    expect(requestReview).not.toHaveBeenCalled();
    await advance(settled + 2000);
    expect(screen.getByTestId('winner-glint', HIDDEN)).toBeTruthy();
    expect(requestReview).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it.each<[string, Screen, Parameters<typeof mount>[1]]>([
    ['a lost match offline', 'offline', {}],
    ['a lost match online', 'online', {}],
    ['a device passed between people', 'offline', { scores: ANA_AHEAD, saved: { ...ENDING, players: ENDING.players.map((p) => ({ ...p, type: 'human' as const })) } }],
  ])('is not asked for after %s', async (_name, where, options) => {
    const view = await mount(where, options);
    await advance(settled + 2000);
    expect(screen.getByTestId('match-winner-name', HIDDEN)).toBeTruthy();
    expect(requestReview).not.toHaveBeenCalled();
    await view.unmount();
  });

  // Any touch on the table skips the ending to its settled board, the one on a board key included.
  it.each<[Screen, string, Parameters<typeof mount>[1]]>([
    ['offline', 'btn-new-match', { scores: ANA_AHEAD }],
    ['offline', 'btn-home', { scores: ANA_AHEAD }],
    ['online', 'btn-rivincita', { round: anaWins }],
  ])('is not asked for when, %s, %s is pressed before the board has settled', async (where, key, won) => {
    const view = await mount(where, won);
    // To the frame the keys take a press, which is before the board has settled.
    for (let ms = 0; !pressable(key) && ms < settled; ms += 16) await advance(16);
    expect(pressable(key)).toBe(true);
    expect(requestReview).not.toHaveBeenCalled();
    await touch(screen.getByTestId(key, HIDDEN));
    // The finger is still down: a press is not over in the frame it began.
    await advance(160);
    await act(async () => void fireEvent.press(screen.getByTestId(key, HIDDEN)));
    // The server answers a vote with the table's tally, and deals only after that.
    if (where === 'online') await live.deliver('game:vote_state', { votes: ['alice'], total: 4 });
    await advance(5000);
    expect(requestReview).not.toHaveBeenCalled();
    await view.unmount();
  });
});
