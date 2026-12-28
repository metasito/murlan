// tests/native/trickWinnerBanner.test.tsx — the seat that takes a trick is shown once per trick, for every
// trick: its name goes gold and its face glad as the cards reach it.
//
// The seat that wins a trick leads the next one, so the same seat winning two
// tricks in a row is ordinary play rather than an edge case: with two players
// one closing pass follows another with the same seat named, and with three a
// pass that closes nothing comes between.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getAnimatedStyle } from './harness/animatedStyle';

// Reduced motion collapses a played card's flight to a single timer, so the
// pile reaches its settled state on a tick rather than on a spring callback.
import { bootFeedback, startsOf } from './helpers/feedback';
import { GameTable } from '@/components/GameTable';
import type { Card, Combination, GameState, Player } from '@/lib/game/gameEngine';
import { TRICK_TAKEN_MS } from '@/components/table/trick';
import { cardSpokenName } from '@/lib/cardNames';
import { t } from '@/lib/i18n';
import { setMotion } from './harness/env';
import { aThreePlayed } from '../support/game';
import { replayStateAt, type ReplayDto } from '@/lib/game/replay';

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};

const WINNER = 'Besi';
const WINNER_SEAT = 1;

const KING: Card = { id: 'K_hearts', rank: 'K', suit: 'hearts', isJoker: false };
const LED: Combination = { type: 'single', cards: [KING], strength: 13 };

const seat = (id: string, name: string): Player => ({ id, name, hand: [], type: 'human' });

const state = (over: Partial<GameState>): GameState => ({
  players: [seat('player_0', 'Ana'), seat('player_1', WINNER)],
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: WINNER_SEAT,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: 'deal' },
  ...over,
});

/** The pass that closed the trick in the winner's favour, as move `seq`. */
const closed = (seq: number) => state({ lastMove: { seq, kind: 'pass', seat: 0, closedTrick: true } });
/** The winner leading the next trick. */
const leading = (seq: number) => state({ lastPlayedCombination: LED, lastMove: { seq, kind: 'play', seat: WINNER_SEAT } });
/** A pass that closed nothing, three-handed. */
const between = (seq: number) => state({ lastMove: { seq, kind: 'pass', seat: 0, closedTrick: false } });

const noop = () => {};

const table = (gameState: GameState, scrubbed = false) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <GameTable
      gameState={gameState}
      scrubbed={scrubbed}
      viewerSeat={0}
      onPlay={noop}
      onPass={noop}
      onQuit={noop}
      onExchangeGive={noop}
    />
  </SafeAreaProvider>
);

/** How gold the winner's name is; 0 where nothing marks it. */
const gold = () => {
  const name = screen.queryByTestId('seat-name-gold', { includeHiddenElements: true });
  return name ? Number((getAnimatedStyle(name) as { opacity?: number }).opacity) : 0;
};
const pileArea = () => within(screen.getByTestId('pile-area'));
/** The brightest the name gets within `ms`. */
const brightest = async (ms: number) => {
  let most = 0;
  for (let at = 0; at < ms; at += 16) {
    await act(async () => {
      jest.advanceTimersByTime(16);
    });
    most = Math.max(most, gold());
  }
  return most;
};
const taken = () => brightest(TRICK_TAKEN_MS + 300);
const settled = async () => {
  await act(async () => {
    jest.advanceTimersByTime(4000);
  });
  expect(gold()).toBe(0);
};
const turnWord = () => {
  const word = within(screen.getByTestId('your-turn', { includeHiddenElements: true })).getByText(t('gameShared.yourTurn'), { includeHiddenElements: true });
  return Number((getAnimatedStyle(word.parent!) as { opacity?: number }).opacity);
};

beforeEach(() => setMotion('on'));

describe('the seat that takes a trick', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('is marked again when it takes the next one, and not by a pass that closes nothing', async () => {
    const r = await render(table(leading(1)));
    await settled();
    await act(async () => r.rerender(table(closed(2))));
    expect(await taken()).toBe(1);
    await settled();

    await act(async () => r.rerender(table(leading(3))));
    await settled();
    await act(async () => r.rerender(table({ ...leading(3), ...between(4), lastPlayedCombination: LED })));
    expect(await taken()).toBe(0);

    await act(async () => r.rerender(table(closed(5))));
    expect(await taken()).toBe(1);
    expect(startsOf('trick_win_theirs')).toHaveLength(2);
    await r.unmount();
  });

  it("is marked by a later round's close that repeats an earlier round's count and seat", async () => {
    // `seq` starts again at every deal, so the same move number comes round again.
    const r = await render(table(leading(7)));
    await settled();
    await act(async () => r.rerender(table(closed(8))));
    expect(await taken()).toBe(1);
    await settled();

    await act(async () => r.rerender(table(state({ lastMove: { seq: 0, kind: 'deal' } }))));
    await act(async () => r.rerender(table(leading(7))));
    await settled();
    await act(async () => r.rerender(table(closed(8))));
    expect(await taken()).toBe(1);
    await r.unmount();
  });

  it('has its cards before the turn is called', async () => {
    await act(async () => setMotion('off'));
    const mine = { players: [seat('player_0', 'Ana'), seat('player_1', WINNER)].map((p) => ({ ...p, hand: [QUEEN] })) };
    const r = await render(table({ ...state({ ...mine, lastPlayedCombination: LED, lastPlayedBy: 0, lastMove: { seq: 1, kind: 'play', seat: 0 } }), currentTurnIndex: 1 }));
    await settled();
    await act(async () => r.rerender(table(state({ ...mine, lastPlayedBy: 0, lastMove: { seq: 2, kind: 'pass', seat: 1, closedTrick: true } }))));
    let at = 0;
    for (; at < 3000 && turnWord() === 0; at += 16) {
      await act(async () => {
        jest.advanceTimersByTime(16);
      });
    }
    expect(at).toBeGreaterThanOrEqual(TRICK_TAKEN_MS - 16);
    expect(at).toBeLessThan(TRICK_TAKEN_MS + 200);
    expect(screen.queryByTestId('sweep-cards', { includeHiddenElements: true })).toBeNull();
    await r.unmount();
  });
});

const QUEEN: Card = { id: 'Q_hearts', rank: 'Q', suit: 'hearts', isJoker: false };
const NEXT_LEAD: Combination = { type: 'single', cards: [QUEEN], strength: 12 };
/** Besi leads the King, Ana's pass closes the trick, Besi leads the Queen. */
const REPLAY = {
  id: 'r1',
  finishedAt: '2026-10-16T10:00:00.000Z',
  gameMode: 'free_for_all',
  seats: [
    { seatIndex: 0, userId: 'u0', name: 'Ana' },
    { seatIndex: 1, userId: 'u1', name: WINNER },
  ],
  finishingOrder: [],
  moves: [
    { seat: WINNER_SEAT, combo: LED, handCounts: [3, 2] },
    { seat: 0, combo: null, handCounts: [3, 2] },
    { seat: WINNER_SEAT, combo: NEXT_LEAD, handCounts: [3, 1] },
  ],
} as unknown as ReplayDto;
/** The replay at `index`; `scrubbed` when the screen reached it by anything but a step forward. */
const at = (index: number, scrubbed = false) => table(replayStateAt(REPLAY, index), scrubbed);
const onFelt = (card: Card) => pileArea().queryByLabelText(cardSpokenName(card, t), { includeHiddenElements: true });

describe('a taken trick in a replay', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  // D4: a replay shows the winner as live play does, when it steps onto the pass that closed the trick.
  it('marks the winner once the scrubber steps onto the closing pass', async () => {
    const r = await render(at(0));
    // Past the lead's landing, whose pile-up window would mask the sting.
    await settled();
    await act(async () => r.rerender(at(1)));
    expect(await taken()).toBe(1);
    expect(startsOf('trick_win_theirs')).toHaveLength(1);
    await r.unmount();
  });

  it('clears the felt on a step back onto the closing pass, rather than sweeping the later lead to the winner', async () => {
    const r = await render(at(2));
    await act(async () => {
      jest.advanceTimersByTime(4000);
    });
    expect(onFelt(QUEEN)).not.toBeNull();

    await act(async () => r.rerender(at(1, true)));
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    expect(onFelt(QUEEN)).toBeNull();

    await r.unmount();
  });

  it('is silent on a scrub: a step back or a jump onto the closing pass sounds neither the pass nor the sting, and marks nobody', async () => {
    const back = await render(at(2));
    await act(async () => {
      jest.advanceTimersByTime(4000);
    });
    await act(async () => back.rerender(at(1, true)));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(startsOf('pass')).toHaveLength(0);
    expect(startsOf('trick_win_theirs')).toHaveLength(0);
    expect(gold()).toBe(0);
    await back.unmount();

    const jump = await render(at(-1));
    await act(async () => jump.rerender(at(1, true)));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(startsOf('pass')).toHaveLength(0);
    expect(startsOf('trick_win_theirs')).toHaveLength(0);
    expect(gold()).toBe(0);
    await jump.unmount();
  });
});
