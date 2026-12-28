import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GameTable } from '@/components/GameTable';
import type { GameState } from '@/lib/game/gameEngine';
import { bootFeedback, effects, soundOf } from './helpers/feedback';
import { playBotRound } from './helpers/botRound';

const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 34, bottom: 0 } };
const noop = () => {};

export function pileUps(starts: number[], windowS: number): number[][] {
  const sorted = [...starts].sort((a, b) => a - b);
  return sorted.flatMap((t, i) => (i > 0 && t - sorted[i - 1] < windowS ? [[sorted[i - 1], t]] : []));
}

const table = (s: GameState) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <GameTable gameState={s} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} placementPoints={{}} />
  </SafeAreaProvider>
);

describe('one table state change sounds one thing', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('the checker flags two starts inside the window and not two outside it', () => {
    expect(pileUps([10, 10.03, 11], 0.05)).toEqual([[10, 10.03]]);
    expect(pileUps([10, 10.2], 0.05)).toEqual([]);
  });

  it('a whole bot round never starts two effects within 50 ms', async () => {
    const r = await playBotRound(table);
    // The going-out's own card, the weight under three of a kind and a straight's steps are layers of their cue, not a second cue.
    const starts = effects().filter((n) => !['goingOutCard', 'comboWeight', 'climb'].includes(soundOf(n)!)).map((n) => n.startedAt!);
    expect(starts.length).toBeGreaterThanOrEqual(6);
    expect(pileUps(starts, 0.05)).toEqual([]);
    await r.unmount();
  }, 480_000);
});
