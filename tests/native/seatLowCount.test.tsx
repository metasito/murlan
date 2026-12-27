import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';

import { TurnLight } from '@/components/table/tablePicture';
import { LAYOUT, OpponentSeat } from './helpers/tableSeat';
import { LastCard, Motion } from '@/lib/theme';
import type { Player } from '@/lib/game/gameEngine';
import { getAnimatedStyle } from './harness/animatedStyle';
import { setMotion } from './harness/env';

const PLAYER: Player = { id: 'player_1', name: 'Besi', hand: [], type: 'human' };

async function badgeAt(cardCount: number) {
  const r = await render(<OpponentSeat place="top" player={PLAYER} isActive={false} cardCount={cardCount} />);
  const bubble = StyleSheet.flatten(screen.getByTestId('seat-card-count').props.style);
  const digit = StyleSheet.flatten(screen.getByText(String(cardCount)).props.style);
  await r.unmount();
  return { bubble, digit };
}

beforeEach(() => setMotion('on'));

describe('a seat down to its last card', () => {
  it("paints its count red, in white and larger than the others", async () => {
    const many = await badgeAt(14);
    const last = await badgeAt(1);
    expect(last.bubble.height).toBeGreaterThan(many.bubble.height as number);
    expect(last.digit.fontSize).toBeGreaterThan(many.digit.fontSize as number);
    expect(last.bubble.backgroundColor).toBe(LastCard.fill);
    expect(last.digit.color).toBe(LastCard.ink);
    expect(many.bubble.backgroundColor).not.toBe(LastCard.fill);
    expect(many.digit.color).not.toBe(LastCard.ink);
  });

  it('is not the last card while a deal has landed only one of thirteen', async () => {
    const dealArrivals = { at: Array.from({ length: 13 }, (_, i) => i * 100), clock: makeMutable(50) };
    const r = await render(<OpponentSeat place="top" player={PLAYER} isActive={false} cardCount={13} dealArrivals={dealArrivals} />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByText('1')).toBeTruthy();
    const bubble = StyleSheet.flatten(screen.getByTestId('seat-card-count').props.style);
    expect(bubble.backgroundColor).not.toBe(LastCard.fill);
    await r.unmount();
  });
});

describe("the light on a seat that comes down to its last card", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });
  const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
  const light = () => {
    const [x, , { scaleX: scale }] = (getAnimatedStyle(screen.getByTestId('turn-light', { includeHiddenElements: true })) as { transform: [{ translateX: number }, object, { scaleX: number }, object] }).transform;
    return { x: x.translateX, scale };
  };

  it.each([
    ['off', true],
    ['on', false],
  ] as const)('less motion %s: spreads once and only then moves on: %s', async (motion, spreads) => {
    await setMotion(motion);
    const r = await render(<TurnLight places={LAYOUT.turnLight} on="left" />);
    const left = light().x;
    await r.rerender(<TurnLight places={LAYOUT.turnLight} on="left" lasts="left" />);
    await pass(60);
    await r.rerender(<TurnLight places={LAYOUT.turnLight} on="right" lasts="left" />);
    await pass(Motion.lastCard / 2 - 60);
    expect(light().scale > 1.2).toBe(spreads);
    expect(light().x === left).toBe(spreads);
    await pass(Motion.lastCard + 400);
    expect(light().scale).toBeCloseTo(1);
    expect(light().x).toBeGreaterThan(left + 100);
    await r.rerender(<TurnLight places={LAYOUT.turnLight} on="left" lasts="left" />);
    await pass(Motion.lastCard / 2);
    expect(light().scale).toBeCloseTo(1);
    await r.unmount();
  });
});

describe('the last seconds of a seat on move', () => {
  const at = (elapsed: number) => ({ key: 'turn', seconds: 30, counting: true, elapsedMs: () => elapsed });

  it.each([
    [15_000, null],
    [26_000, '4'],
    [30_000, null],
  ])('after %i ms of thirty its bead reads %s', async (elapsed, reads) => {
    const r = await render(<OpponentSeat place="left" player={PLAYER} isActive cardCount={9} countdown={at(elapsed)} />);
    const bead = screen.queryByTestId('seat-seconds', { includeHiddenElements: true });
    if (reads === null) expect(bead).toBeNull();
    else expect(bead).toHaveTextContent(reads);
    await r.unmount();
  });
});

describe('the badge of a seat down to its last card', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    setMotion('off');
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const size = () => {
    const { transform } = getAnimatedStyle(screen.getByTestId('seat-card-count')) as { transform: { scaleX: number }[] };
    return transform[0].scaleX;
  };
  const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
  const seat = (cardCount: number) => <OpponentSeat place="top" player={PLAYER} isActive={false} cardCount={cardCount} />;

  it('stands still on a seat first drawn there', async () => {
    const r = await render(seat(1));
    await wait(400);
    expect(size()).toBe(1);
    await r.unmount();
  });

  it('swells once as the seat comes down to it', async () => {
    const r = await render(seat(2));
    await r.rerender(seat(1));
    await wait(Motion.duration.shift + 200);
    expect(size()).toBeGreaterThan(1.2);
    await wait(1000);
    expect(size()).toBeCloseTo(1);
    await r.unmount();
  });
});
