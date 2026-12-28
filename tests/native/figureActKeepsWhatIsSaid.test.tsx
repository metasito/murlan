// tests/native/figureActKeepsWhatIsSaid.test.tsx — a figure's card lands while it is saying something: it goes on saying it.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import Animated from 'react-native-reanimated';
import type { Act } from '@/components/table/figureActModel';
import { useFigureAct } from '@/components/table/useFigureAct';
import { getAnimatedStyle } from './harness/animatedStyle';

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

let play: (next: Act) => void;
function Figure() {
  const acts = useFigureAct('left', 1);
  React.useEffect(() => {
    play = acts.play;
  });
  return <Animated.View testID="figure" style={acts.style} />;
}
const wait = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
const stands = () => {
  const { transform } = getAnimatedStyle(screen.getByTestId('figure')) as unknown as { transform: Record<string, number>[] };
  return { x: transform[0].translateX, large: transform[3].scaleX };
};

it('finishes a laugh its own card lands in, and leans to the table for the next one', async () => {
  await render(<Figure />);
  await act(async () => play('laugh'));
  await wait(500);
  await act(async () => play('puts'));
  await wait(50);
  expect(stands()).toEqual({ x: 0, large: expect.closeTo(1.15, 5) });

  await wait(2000);
  await act(async () => play('puts'));
  await wait(50);
  expect(stands().x).toBeGreaterThan(0);
});
