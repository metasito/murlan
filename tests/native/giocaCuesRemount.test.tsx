// tests/native/giocaCuesRemount.test.tsx — GIOCA flashes when the staging changes, not when the
// control mounts over a staging that was already there (the seat turning back from spectator).
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { getAnimatedStyle } from './harness/animatedStyle';
import { useGiocaCues } from '@/components/useTableFeedback';
import { Motion } from '@/lib/theme';

function Probe({ count, ready = false }: { count: number; ready?: boolean }) {
  const { flashStyle, swell } = useGiocaCues(count, true, ready);
  const swollen = useAnimatedStyle(() => ({ opacity: swell.value }));
  return (
    <>
      <Animated.View testID="flash" style={flashStyle} />
      <Animated.View testID="swell" style={swollen} />
    </>
  );
}

const flash = () => (getAnimatedStyle(screen.getByTestId('flash')) as { opacity: number }).opacity;
const swell = () => (getAnimatedStyle(screen.getByTestId('swell')) as { opacity: number }).opacity;
const halfTap = () => act(async () => jest.advanceTimersByTime(Motion.duration.tap / 2));

describe("GIOCA's flash", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('stays dark when it mounts over a staged count, and fires when the count then changes', async () => {
    const view = await render(<Probe count={2} />);
    await halfTap();
    expect(flash()).toBe(0);

    await view.rerender(<Probe count={3} />);
    await halfTap();
    expect(flash()).toBeGreaterThan(0);
    await view.unmount();
  });
});

describe("GIOCA's swell", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('comes once as the key comes alive and settles, not for a key first drawn alive', async () => {
    const view = await render(<Probe count={2} ready />);
    await halfTap();
    expect(swell()).toBe(0);
    await view.rerender(<Probe count={1} />);
    await halfTap();
    expect(swell()).toBe(0);
    await view.rerender(<Probe count={2} ready />);
    await halfTap();
    expect(swell()).toBeGreaterThan(0);
    await act(async () => jest.advanceTimersByTime(Motion.duration.tap + Motion.duration.shift));
    expect(swell()).toBe(0);
    await view.unmount();
  });
});
