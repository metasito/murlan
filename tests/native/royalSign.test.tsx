// tests/native/royalSign.test.tsx — the table's sign is a royal straight's suit from its landing until a little after it has left the pile.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';
import { useLamps } from '@/components/table/lamps';
import { RoyalSign } from '@/components/table/royalSign';
import { useShowClock } from '@/components/table/showClock';
import { NO_LANDING, type LandingSignal } from '@/components/table/useFlightClock';
import { SIGN_BACK_MS } from '@/components/impact';
import type { Suit } from '@/lib/game/gameEngine';
import { Motion } from '@/lib/theme';
import { getAnimatedStyle } from './harness/animatedStyle';
import { fireLanding } from './helpers/landing';

const landing = makeMutable<LandingSignal>(NO_LANDING);
function Table({ royal }: { royal: Suit | null }) {
  const lamps = useLamps('right');
  const show = useShowClock(landing, lamps, 'right');
  return <RoyalSign royal={royal} rim={{ x: 200, y: 40, w: 460, h: 600 }} lamps={lamps} landing={landing} show={show} />;
}
const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
/** How far each sign is turned, the one on top last. */
const all = () => screen.getAllByTestId('royal-sign', { includeHiddenElements: true }).map((sign) => getAnimatedStyle(sign).opacity);
const turned = () => all().at(-1);
const lands = (catchUp = false) => act(async () => fireLanding(landing, { cards: 5, tier: 'royal_straight', catchUp }));

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

it('turns the sign as the straight lands, keeps it while it lies there, and turns it back after', async () => {
  const { rerender } = await render(<Table royal={null} />);
  await rerender(<Table royal="hearts" />);
  await pass(100);
  expect(turned()).toBe(0);
  await act(async () => fireLanding(landing, { cards: 5, tier: 'royal_straight' }));
  await pass(5000);
  expect(turned()).toBe(1);
  await rerender(<Table royal={null} />);
  await pass(Motion.landing.sign.stays - 100);
  expect(turned()).toBe(1);
  await pass(Motion.landing.sign.back + 200);
  expect(turned()).toBe(0);
});

it('waits for the landing of a second straight of the same suit as well', async () => {
  const { rerender } = await render(<Table royal={null} />);
  await rerender(<Table royal="hearts" />);
  await lands();
  await pass(500);
  await rerender(<Table royal={null} />);
  await pass(SIGN_BACK_MS + 200);
  await rerender(<Table royal="hearts" />);
  await pass(100);
  expect(turned()).toBe(0);
  await lands();
  await pass(100);
  expect(turned()).toBe(1);
});

it('keeps the beaten suit in the cloth until the one that beats it has landed over it', async () => {
  const { rerender } = await render(<Table royal={null} />);
  await rerender(<Table royal="spades" />);
  await lands();
  await pass(500);
  await rerender(<Table royal="hearts" />);
  await pass(400);
  expect(all()).toEqual([1, 0]);
  await lands();
  await pass(100);
  expect(turned()).toBe(1);
});

it('lies turned under a straight that was on the pile already, and under one a returning player is caught up with', async () => {
  const { rerender } = await render(<Table royal="hearts" />);
  await pass(100);
  expect(turned()).toBe(1);
  await rerender(<Table royal="spades" />);
  await lands(true);
  await pass(Motion.landing.sign.calm + 100);
  expect(turned()).toBe(1);
});
