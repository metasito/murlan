// The next-round vote's deadline (docs/product/GAME-RULES.md § Decisions) counts down on
// the results screen round the key that carries the vote.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { GameTable } from '@/components/GameTable';
import type { RoundVoteNote } from '@/components/table/notices/netNotes';
import type { Card, GameState, Player } from '@/lib/game/gameEngine';
import { CLOCK_RUNNING_OUT_SECONDS } from '@/components/turnTimerUi';
import { aThreePlayed } from '../support/game';
import { bootFeedback, effects, soundOf } from './helpers/feedback';

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};

const seat = (i: number): Player => ({
  id: `player_${i}`,
  name: ['Ana', 'Besi'][i],
  hand: i === 1 ? [{ id: '3_spades', rank: '3', suit: 'spades', isJoker: false } as Card] : [],
  type: 'human',
});

const results: GameState = {
  players: [seat(0), seat(1)],
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: true,
  finishingOrder: ['player_0', 'player_1'],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: 'deal' },
};

const noop = () => {};

const table = (roundVote: RoundVoteNote) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <GameTable
      ownLink="up"
      gameState={results}
      viewerSeat={0}
      onPlay={noop}
      onPass={noop}
      onQuit={noop}
      onExchangeGive={noop}
      turnTimer={{ seconds: 0, table: 'online' }}
      roundVote={roundVote}
    />
  </SafeAreaProvider>
);

const vote = { voted: false, votes: 0, total: 2, onPress: noop };
const count = () => screen.queryByTestId('key-clock-count', { includeHiddenElements: true })?.props.children;
/** The share of the key's ring still standing. */
const ring = () => {
  const [left, all] = (screen.getByTestId('key-clock-left', { includeHiddenElements: true }).props.strokeDasharray as number[] | undefined) ?? [1, 1];
  return left / all;
};
const advance = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

describe('the next-round vote deadline on the results screen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('counts down from the seconds the server sent, and on over its whole length when a vote sends what is left', async () => {
    const view = await render(table({ ...vote, deadline: { seconds: 30, resetKey: '1000' } }));
    await advance(0);
    expect(ring()).toBe(1);
    expect(count()).toBe(30);

    await advance(5000);
    expect(ring()).toBeCloseTo(25 / 30);
    expect(count()).toBe(25);

    await view.rerender(table({ ...vote, deadline: { seconds: 12, resetKey: '1000' } }));
    await advance(0);
    expect(ring()).toBeCloseTo(12 / 30);
    expect(count()).toBe(12);
    await view.unmount();
  });

  it.each([
    [false, 1],
    [true, 0],
  ])('sounds the running-out alarm only while the viewer still owes the vote (voted: %s)', async (voted, voices) => {
    await bootFeedback();
    const view = await render(table({ ...vote, voted, deadline: { seconds: CLOCK_RUNNING_OUT_SECONDS + 2, resetKey: '1000' } }));
    await advance(4000);
    expect(count()).toBe(CLOCK_RUNNING_OUT_SECONDS - 2);
    expect(effects().filter((n) => soundOf(n) === 'clockRunningOut')).toHaveLength(voices);
    await view.unmount();
  });

  it('shows no clock while the vote carries no deadline', async () => {
    const view = await render(table(vote));
    await advance(1000);
    expect(screen.queryByTestId('key-clock', { includeHiddenElements: true })).toBeNull();
    await view.unmount();
  });
});
