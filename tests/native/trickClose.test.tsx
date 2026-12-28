// tests/native/trickClose.test.tsx — winning a trick pays off on the cards
// that won it.
//
// `processPass` clears `lastPlayedCombination` and records the closing pass in the
// same transition, so the table sees both on one commit. Taken naively that
// wipes the felt before the winner has it, and plays the new-round sting ahead
// of the trick-win sting.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getAnimatedStyle } from './harness/animatedStyle';

// Reduced motion collapses the card's flight to a single timer, so the pile
// reaches its settled state on a tick rather than on a spring callback.
import { bootFeedback, ctxTime, startsOf } from './helpers/feedback';
import { newEpoch } from './mocks/audioApi';
import { GameTable } from '@/components/GameTable';
import { SWEEP_MS, TRICK_BEAT_MS, TRICK_TAKEN_MS } from '@/components/table/trick';
import { cardSpokenName } from '@/lib/cardNames';
import { t } from '@/lib/i18n';
import type { Card, Combination, GameState, Player } from '@/lib/game/gameEngine';
import { setMotion } from './harness/env';
import { BOT_THINK_MS } from '@/lib/game/turnSchedule';
import { aThreePlayed } from '../support/game';

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};

const KING: Card = { id: 'K_hearts', rank: 'K', suit: 'hearts', isJoker: false };
const ACE: Card = { id: 'A_spades', rank: 'A', suit: 'spades', isJoker: false };

const single = (card: Card): Combination => ({
  type: 'single',
  cards: [card],
  strength: 13,
});

const seat = (id: string, name: string): Player => ({ id, name, hand: [], type: 'human' });

const state = (over: Partial<GameState>): GameState => ({
  players: [seat('player_0', 'Ana'), seat('player_1', 'Besi')],
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: 'deal' },
  ...over,
});

const noop = () => {};

const table = (gameState: GameState) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <GameTable
      gameState={gameState}
      viewerSeat={0}
      onPlay={noop}
      onPass={noop}
      onQuit={noop}
      onExchangeGive={noop}
    />
  </SafeAreaProvider>
);

/** The named card, as drawn on the felt rather than anywhere else on screen. */
const onFelt = (card: Card) =>
  within(screen.getByTestId('pile-area')).queryByLabelText(cardSpokenName(card, t));

/** Seat 1 leads the King; seat 0's pass closes the trick in seat 1's favour. */
const LED = state({ lastPlayedCombination: single(KING), lastPlayedBy: 1, currentTurnIndex: 0, lastMove: { seq: 1, kind: 'play', seat: 1 } });
const CLOSED = state({ lastPlayedCombination: null, lastPlayedBy: 1, lastMove: { seq: 2, kind: 'pass', seat: 0, closedTrick: true } });

beforeEach(() => setMotion('on'));

describe('the pass that closes a trick', () => {
  it('has the taken cards with their winner before a bot could lead', () => {
    expect(TRICK_TAKEN_MS).toBeLessThan(BOT_THINK_MS);
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('holds the winning cards on the felt, then clears them', async () => {
    const r = await render(table(LED));
    // Let the played card finish its (collapsed) flight onto the pile.
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(onFelt(KING)).toBeTruthy();

    await act(async () => r.rerender(table(CLOSED)));
    expect(onFelt(KING)).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(TRICK_BEAT_MS - 1);
    });
    expect(onFelt(KING)).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(2);
    });
    expect(onFelt(KING)).toBeNull();

    await r.unmount();
  });

  it('holds and sounds a close that reaches the table with a move it never saw', async () => {
    // A reconnect, or two commits in one update: the pass before the close is never drawn.
    const r = await render(table(LED));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    newEpoch();

    await act(async () => r.rerender(table({ ...CLOSED, lastMove: { seq: 3, kind: 'pass', seat: 0, closedTrick: true } })));
    expect(startsOf('trick_win_theirs')).toHaveLength(1);
    await act(async () => {
      jest.advanceTimersByTime(TRICK_BEAT_MS - 1);
    });
    expect(onFelt(KING)).toBeTruthy();

    await r.unmount();
  });

  it.each([
    ['the viewer', 0, 'trick_win', 'trick_win_theirs'],
    ['another seat', 1, 'trick_win_theirs', 'trick_win'],
  ] as const)('sounds a trick %s took as its own', async (_who, winner, heard, unheard) => {
    const led = state({ lastPlayedCombination: single(KING), lastPlayedBy: winner, currentTurnIndex: 1 - winner, lastMove: { seq: 1, kind: 'play', seat: winner } });
    const r = await render(table(led));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    newEpoch();

    await act(async () => r.rerender(table(state({ lastPlayedBy: winner, currentTurnIndex: winner, lastMove: { seq: 2, kind: 'pass', seat: 1 - winner, closedTrick: true } }))));
    expect(startsOf(heard)).toHaveLength(1);
    expect(startsOf(unheard)).toHaveLength(0);

    await r.unmount();
  });

  it('sounds the watched seat\'s trick as another\'s to a spectator, who has no side', async () => {
    const watched = (s: GameState) => (
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable gameState={s} viewerSeat={0} spectating onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
      </SafeAreaProvider>
    );
    const r = await render(watched(state({ lastPlayedCombination: single(KING), lastPlayedBy: 0, currentTurnIndex: 1, lastMove: { seq: 1, kind: 'play', seat: 0 } })));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    newEpoch();

    await act(async () => r.rerender(watched(state({ lastPlayedBy: 0, currentTurnIndex: 0, lastMove: { seq: 2, kind: 'pass', seat: 1, closedTrick: true } }))));
    expect(startsOf('trick_win_theirs')).toHaveLength(1);
    expect(startsOf('trick_win')).toHaveLength(0);

    await r.unmount();
  });

  it('sounds a trick the viewer\'s partner took as the viewer\'s side\'s', async () => {
    const teams = (over: Partial<GameState>) =>
      state({
        gameMode: 'teams',
        players: [0, 1, 2, 3].map((i) => ({ ...seat(`player_${i}`, `P${i}`), team: i % 2 === 0 ? 'A' : 'B' }) as Player),
        ...over,
      });
    const r = await render(table(teams({ lastPlayedCombination: single(KING), lastPlayedBy: 2, currentTurnIndex: 3, lastMove: { seq: 1, kind: 'play', seat: 2 } })));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    newEpoch();

    await act(async () => r.rerender(table(teams({ lastPlayedBy: 2, currentTurnIndex: 2, lastMove: { seq: 2, kind: 'pass', seat: 1, closedTrick: true } }))));
    expect(startsOf('trick_win')).toHaveLength(1);

    await r.unmount();
  });

  it('plays the trick-win sting before the new-round sting', async () => {
    const r = await render(table(LED));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    newEpoch();

    await act(async () => r.rerender(table(CLOSED)));
    expect(startsOf('trick_win_theirs')).toHaveLength(1);
    expect(startsOf('trick_start')).toEqual([]);

    await act(async () => {
      jest.advanceTimersByTime(TRICK_BEAT_MS + 1);
    });
    expect(startsOf('trick_start')).toHaveLength(1);
    expect(startsOf('trick_win_theirs')[0]).toBeLessThan(startsOf('trick_start')[0]);

    await r.unmount();
  });

  it('lets the next lead end the hold early, landing on a cleared pile', async () => {
    const r = await render(table(LED));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });

    await act(async () => r.rerender(table(CLOSED)));
    // Seat 1 won the trick, so seat 1 leads the next one — well inside the hold.
    await act(async () => {
      jest.advanceTimersByTime(200);
      r.rerender(
        table(state({ lastPlayedCombination: single(ACE), lastPlayedBy: 1, lastMove: { seq: 3, kind: 'play', seat: 1 } }))
      );
    });
    await act(async () => {
      jest.advanceTimersByTime(500);
    });

    expect(onFelt(ACE)).toBeTruthy();
    expect(onFelt(KING)).toBeNull();

    await r.unmount();
  });

  describe('with motion on', () => {
    beforeEach(() => setMotion('off'));

    const swept = (card: Card) =>
      within(screen.getByTestId('sweep-cards', { includeHiddenElements: true })).queryByLabelText(cardSpokenName(card, t), { includeHiddenElements: true });
    const travelled = () => {
      const { transform } = getAnimatedStyle(screen.getByTestId('sweep-cards', { includeHiddenElements: true })) as { transform: readonly { translateX?: number; translateY?: number }[] };
      return Math.hypot(transform[0].translateX ?? 0, transform[1].translateY ?? 0);
    };

    it('sweeps the winning cards off the felt once the hold ends', async () => {
      const r = await render(table(LED));
      await act(async () => r.rerender(table(CLOSED)));
      await act(async () => {
        jest.advanceTimersByTime(TRICK_BEAT_MS + 1);
      });
      expect(swept(KING)).toBeTruthy();
      expect(onFelt(KING)).toBeNull();

      await act(async () => {
        jest.advanceTimersByTime(0.8 * SWEEP_MS);
      });
      expect(travelled()).toBeGreaterThan(1);
      await act(async () => {
        jest.advanceTimersByTime(0.2 * SWEEP_MS + 32);
      });
      expect(screen.queryByTestId('sweep-cards')).toBeNull();

      await r.unmount();
    });

    it('sounds the sweep as the cards leave, not once they have arrived', async () => {
      const r = await render(table(LED));
      await act(async () => {
        jest.advanceTimersByTime(1500);
      });
      newEpoch();
      const closedAt = performance.now();
      await act(async () => r.rerender(table(CLOSED)));
      await act(async () => {
        await jest.advanceTimersByTimeAsync(TRICK_TAKEN_MS);
      });
      const [sweep] = startsOf('trick_start');
      expect(sweep - ctxTime(closedAt + TRICK_BEAT_MS)).toBeLessThan(0.05);
      await r.unmount();
    });

    it('still sweeps them when a player leads inside the hold', async () => {
      const r = await render(table(LED));
      await act(async () => r.rerender(table(CLOSED)));
      await act(async () => {
        jest.advanceTimersByTime(TRICK_BEAT_MS / 2);
        r.rerender(
          table(state({ lastPlayedCombination: single(ACE), lastPlayedBy: 1, lastMove: { seq: 3, kind: 'play', seat: 1 } }))
        );
      });
      expect(swept(KING)).toBeTruthy();
      expect(swept(ACE)).toBeNull();
      expect(onFelt(KING)).toBeNull();

      await r.unmount();
    });
  });
});
