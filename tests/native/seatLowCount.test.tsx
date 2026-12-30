import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, render, renderHook, screen } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';

import type { FlyDirection } from '@/components/seatLayout';
import { burnOf, REST_SHADE, restOf, shadeOf } from '@/components/table/lampLight';
import { levelsOf, useLamps } from '@/components/table/lamps';
import { OpponentSeat } from './helpers/tableSeat';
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

  it.each([
    ['off', true],
    ['on', false],
  ] as const)('less motion %s: swells once and only then moves on: %s', async (motion, swells) => {
    await setMotion(motion);
    const r = await renderHook(({ on, lasts }: { on: FlyDirection; lasts: string }) => useLamps(on, lasts), { initialProps: { on: 'left', lasts: '' } });
    const lamps = r.result.current;
    await r.rerender({ on: 'left', lasts: 'left' });
    await pass(60);
    await r.rerender({ on: 'right', lasts: 'left' });
    await pass(Motion.lastCard / 2 - 60);
    expect(lamps.swell.get() > 0.2).toBe(swells);
    expect(lamps.left.get()).toBe(swells ? 1 : 0);
    await pass(Motion.lastCard + 400);
    expect(lamps.swell.get()).toBeCloseTo(0);
    expect([lamps.left.get(), lamps.right.get()]).toEqual([0, 1]);
    await r.rerender({ on: 'left', lasts: 'left' });
    await pass(Motion.lastCard / 2);
    expect(lamps.swell.get()).toBeCloseTo(0);
    await r.unmount();
  });

  it('names nobody else while it stays: the next seat keeps down, without its ring, until the lamp comes', async () => {
    function Table({ on, lasts }: { on: 'top' | 'left'; lasts: string }) {
      const lamps = useLamps(on, lasts);
      return <OpponentSeat place="left" player={PLAYER} isActive={on === 'left'} cardCount={5} lamps={lamps} />;
    }
    await setMotion('off');
    const r = await render(<Table on="top" lasts="" />);
    await r.rerender(<Table on="top" lasts="top" />);
    await pass(60);
    await r.rerender(<Table on="left" lasts="top" />);
    const seen = () => {
      const ring = getAnimatedStyle(screen.getByTestId('seat-turn-ring', { includeHiddenElements: true }));
      const [, , { scaleX }] = getAnimatedStyle(screen.getByTestId('seat-figure', { includeHiddenElements: true })).transform as unknown as [unknown, unknown, { scaleX: number }];
      return { ring: ring.opacity, risen: scaleX > 1.02 };
    };
    await pass(Motion.lastCard / 2);
    expect(seen()).toEqual({ ring: 0, risen: false });
    await pass(Motion.lastCard + 400);
    expect(seen()).toEqual({ ring: 1, risen: true });
    await r.unmount();
  });

  it('names and lights the seat an exchange marks, while no lamp burns', async () => {
    const flash = makeMutable({ seat: -1, seq: 0 });
    function Table({ marked }: { marked: boolean }) {
      const lamps = useLamps(null);
      return <OpponentSeat place="left" player={PLAYER} isActive={false} cardCount={5} lamps={lamps} seat={1} marked={marked} flash={flash} />;
    }
    await setMotion('off');
    const r = await render(<Table marked={false} />);
    const seen = () => {
      const of = (id: string) => getAnimatedStyle(screen.getByTestId(id, { includeHiddenElements: true }));
      const [{ translateY }] = of('seat-figure').transform as unknown as [{ translateY: number }];
      return { ring: of('seat-turn-ring').opacity, lit: of('figure-lit').opacity, risen: translateY < -1 };
    };
    await pass(400);
    expect(seen()).toEqual({ ring: 0, lit: 0, risen: false });
    await r.rerender(<Table marked />);
    await pass(Motion.turnLight + 100);
    expect(seen()).toEqual({ ring: 1, lit: 1, risen: true });
    await r.rerender(<Table marked={false} />);
    await pass(Motion.turnLight + 100);
    expect(seen()).toEqual({ ring: 0, lit: 0, risen: false });
    await r.unmount();
  });

  it('is one lamp at a time, and lights the table and its figures more where all swell', async () => {
    const r = await renderHook(({ on }: { on: FlyDirection | null }) => useLamps(on), { initialProps: { on: 'top' as FlyDirection | null } });
    const lamps = r.result.current;
    expect([shadeOf('top', levelsOf(lamps)), restOf(levelsOf(lamps)), burnOf('left', levelsOf(lamps))]).toEqual([1, 0, 0]);
    await act(async () => lamps.swell.set(1));
    expect([shadeOf('top', levelsOf(lamps)), restOf(levelsOf(lamps)), burnOf('left', levelsOf(lamps))]).toEqual([0, 0, 1]);
    await act(async () => lamps.swell.set(0));
    await act(async () => lamps.own.top.set(0.3));
    expect([shadeOf('top', levelsOf(lamps)), burnOf('top', levelsOf(lamps)), burnOf('left', levelsOf(lamps))]).toEqual([0.7, 1, 0]);
    await act(async () => (lamps.own.top.set(0), lamps.dip.set(1), lamps.own.left.set(0.5)));
    expect([shadeOf('top', levelsOf(lamps)), shadeOf('left', levelsOf(lamps)), restOf(levelsOf(lamps))]).toEqual([0, 0.5, REST_SHADE / 2]);
    await act(async () => (lamps.own.left.set(0), lamps.dip.set(0)));
    await r.rerender({ on: null });
    await pass(Motion.turnLight + 100);
    expect([shadeOf('top', levelsOf(lamps)), restOf(levelsOf(lamps))]).toEqual([0, REST_SHADE]);
    expect(lamps.pass.get()).toBeNull();
    await r.unmount();
  });
});

describe('the last seconds of a seat on move', () => {
  const at = (elapsed: number) => ({ key: 'turn', seconds: 30, told: 30, counting: true, elapsedMs: () => elapsed });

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
