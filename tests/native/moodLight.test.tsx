// The last seconds' dark stands round whoever's time runs out, and goes from there: it never jumps to the next seat.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';
import { makeMutable } from 'react-native-reanimated';
import { useLamps } from '@/components/table/lamps';
import { MoodLight } from '@/components/table/moodLight';
import type { FlyDirection } from '@/components/seatLayout';

const RIM = { x: 200, y: 40, w: 460, h: 600 };
const at = (x: number) => ({ x, y: 100, w: 80, h: 80 });
const PLACES = { bottom: at(400), left: at(100), top: at(350), right: at(700) };
const late = makeMutable(1);
function Table({ on }: { on: FlyDirection }) {
  return <MoodLight rim={RIM} places={PLACES} lamps={useLamps(on)} lasts={[]} match={[]} on={on} late={late} />;
}
const stands = () => (StyleSheet.flatten(screen.getByTestId('last-light', { includeHiddenElements: true }).props.style) as ViewStyle & { backgroundImage: string }).backgroundImage;
const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

it('keeps the dark where it was until it has gone', async () => {
  const { rerender } = await render(<Table on="bottom" />);
  await pass(100);
  const before = stands();
  await rerender(<Table on="left" />);
  await pass(100);
  expect(stands()).toBe(before);
  await act(async () => late.set(0));
  await pass(100);
  expect(stands()).not.toBe(before);
});
