// tests/native/roundEndingPill.test.tsx — the score pill's payoff at the end of a round: it
// counts the viewer's gain in on its own clock, a tap jumps it to the settled pill, and reduced
// motion starts it there, its glow still fading over its own length under the app's reduced root.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { ReduceMotion, ReducedMotionConfig } from 'react-native-reanimated';
import { getAnimatedStyle } from './harness/animatedStyle';
import { touch } from './harness/touch';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GameTable } from '@/components/GameTable';
import { setMotionPreference } from '@/lib/accessibility';
import { roundEndingOnsets } from '@/lib/timeline/roundEnding';
import { PODIUM_FROM } from '@/components/table/roundPodiumModel';
import { RoundEnding } from '@/lib/theme';
import type { GameState, Player } from '@/lib/game/gameEngine';
import { aThreePlayed } from '../support/game';

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};
const noop = () => {};
const advance = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
const seat = (i: number): Player => ({ id: `player_${i}`, name: `P${i}`, hand: [], type: i === 0 ? 'human' : 'bot' });
const ENDED: GameState = {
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
};
const BEFORE = 7;
const AFTER = 10;
const { gains, settled, deal } = roundEndingOnsets(4);

const PLAYING: GameState = { ...ENDED, roundOver: false, finishingOrder: [] };
const RESULT = {
  gains: { player_0: AFTER - BEFORE, player_1: 1, player_2: 0, player_3: 0 } as Record<string, number>,
  scores: { player_0: AFTER, player_1: 4, player_2: 2, player_3: 1 } as Record<string, number>,
  target: 21,
};

function table(onRoundLanded: (at: number) => void, gameState: GameState = ENDED, { gains, scores, target } = RESULT) {
  return (
    <>
      <ReducedMotionConfig mode={ReduceMotion.Always} />
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable
          gameState={gameState}
          viewerSeat={0}
          placementPoints={gains}
          matchScore={{ scores, target }}
          onPlay={noop}
          onPass={noop}
          onQuit={noop}
          onExchangeGive={noop}
          onRoundLanded={onRoundLanded}
        />
      </SafeAreaProvider>
    </>
  );
}
const HIDDEN = { includeHiddenElements: true };
const shownTotal = () => Number(screen.getByTestId('score-pill-total', HIDDEN).props.children[0]);
const glow = () => Number(getAnimatedStyle(screen.getByTestId('score-pill-glow', HIDDEN)).opacity);

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  setMotionPreference('system');
});

describe('the score pill at the end of a round', () => {
  it('counts the viewer gain in at its onset, and a tap jumps to the settled pill', async () => {
    const landed = jest.fn();
    const view = await render(table(landed));
    await advance(0);
    expect(landed).toHaveBeenCalledTimes(1);
    expect(shownTotal()).toBe(BEFORE);

    await advance(gains[0] - 100);
    expect(shownTotal()).toBe(BEFORE);
    await touch(screen.getByTestId('pile-area', HIDDEN));
    await advance(16);
    expect(shownTotal()).toBe(AFTER);
    expect(glow()).toBeGreaterThan(0.9);
    expect(landed).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('keeps the viewer on their own score as the result lands and reorders the standings', async () => {
    const at = (scores: number[]) => Object.fromEntries(scores.map((v, i) => [`player_${i}`, v]));
    const target = 101;
    const view = await render(table(noop, PLAYING, { gains: at([0, 0, 0, 0]), scores: at([9, 10, 2, 1]), target }));
    await advance(16);
    const chip = () => [shownTotal(), screen.getAllByText(/^(1st|2nd) place$/, HIDDEN)[0].props.children];
    expect(chip()).toEqual([9, '2nd place']);
    await act(async () => view.rerender(table(noop, ENDED, { gains: at([3, 0, 2, 1]), scores: at([12, 10, 4, 2]), target })));
    expect(chip()).toEqual([9, '2nd place']);
    await advance(settled);
    expect(chip()).toEqual([12, '1st place']);
    await view.unmount();
  });

  it('names nobody on move while the ending holds the table', async () => {
    const view = await render(table(noop));
    expect(screen.queryAllByLabelText('The round is over.', HIDDEN).length).toBeGreaterThan(0);
    expect(screen.queryAllByLabelText(/It's your turn|'s turn/, HIDDEN)).toHaveLength(0);
    await view.unmount();
  });

  it('counts in without a tap by the time the pill has settled', async () => {
    const view = await render(table(noop));
    await advance(settled);
    expect(shownTotal()).toBe(AFTER);
    await view.unmount();
  });

  it('clears the pile as the players come to stand in its place', async () => {
    const view = await render(table(noop));
    const pile = () => Number(getAnimatedStyle(screen.getByTestId('pile-area', HIDDEN)).opacity);
    await advance(PODIUM_FROM - 16);
    expect(pile()).toBe(1);
    await advance(RoundEnding.pileFadeFor + 48);
    expect(pile()).toBe(0);
    await act(async () => view.rerender(table(noop, PLAYING)));
    await advance(16);
    expect(pile()).toBe(1);
    await view.unmount();
  });

  it('keeps the glow fading through the next deal', async () => {
    const view = await render(table(noop));
    await advance(deal);
    await act(async () => view.rerender(table(noop, PLAYING)));
    await advance(16);
    expect(glow()).toBeGreaterThan(0.5);
    await advance(1000);
    expect(glow()).toBe(0);
    await view.unmount();
  });

  it('under reduced motion starts settled, and its glow still fades over its length', async () => {
    setMotionPreference('on');
    const view = await render(table(noop));
    await advance(16);
    expect(shownTotal()).toBe(AFTER);
    await advance(450);
    expect(glow()).toBeGreaterThan(0.2);
    expect(glow()).toBeLessThan(0.8);
    await view.unmount();
  });
});
