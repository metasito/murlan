// tests/native/goingOutCue.test.tsx — a hand emptied mid-round is heard from any seat and felt in the
// viewer's own, under reduced motion too; the landing that ends the round is the round sting's
// (roundStingAtLanding.test.tsx).
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GameTable } from '@/components/GameTable';
import type { Combination, GameState, Player } from '@/lib/game/gameEngine';
import { bootFeedback, haptics, settle, sounds } from './helpers/feedback';
import { card, PAIR } from './helpers/landing';
import { setMotion } from './harness/env';
import { aThreePlayed } from '../support/game';

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};
const noop = () => {};
const LAST: Combination = { type: 'pair', cards: [card('k1', 'K', 'clubs'), card('k2', 'K', 'diamonds')], strength: 13 };
const HELD = [card('h1', '9', 'hearts'), card('h2', '4', 'spades')];

const seat = (i: number, out: number | null): Player => ({
  id: `player_${i}`,
  name: `P${i}`,
  hand: i === out ? [] : HELD,
  type: 'human',
});

const table = (thrower: number, thrown: boolean) => {
  const state: GameState = {
    players: [0, 1, 2, 3].map((i) => seat(i, thrown ? thrower : null)),
    currentTurnIndex: (thrower + 1) % 4,
    lastPlayedCombination: thrown ? LAST : PAIR,
    lastPlayedBy: thrown ? thrower : (thrower + 3) % 4,
    passCount: 0,
    gameMode: 'free_for_all',
    roundOver: false,
    finishingOrder: thrown ? [`player_${thrower}`] : [],
    openingCard: null,
    playedRanks: aThreePlayed(),
    lastMove: thrown ? { seq: 2, kind: 'play', seat: thrower } : { seq: 1, kind: 'play', seat: (thrower + 3) % 4 },
  };
  return (
    <SafeAreaProvider initialMetrics={METRICS}>
      <GameTable gameState={state} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
    </SafeAreaProvider>
  );
};

async function goOut(thrower: number) {
  const r = await render(table(thrower, false));
  await settle(2000);
  await bootFeedback();
  await act(async () => r.rerender(table(thrower, true)));
  await settle(2000);
  const heard = { sounds: sounds(), haptics: haptics() };
  await r.unmount();
  return heard;
}

describe('going out mid-round', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each(['off', 'on'] as const)("the viewer's own: its sound, then medium and light pulses (reduced motion %s)", async (motion) => {
    await setMotion(motion);
    expect(await goOut(0)).toEqual({ sounds: ['goingOut', 'goingOutCard'], haptics: ['impactMedium', 'impactLight'] });
  });

  it("another seat's: its sound, and nothing in the hand", async () => {
    expect(await goOut(2)).toEqual({ sounds: ['goingOut', 'goingOutCard'], haptics: [] });
  });
});
