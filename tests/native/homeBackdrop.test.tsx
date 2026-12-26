// tests/native/homeBackdrop.test.tsx — the home menu's room: only the pictures that have been in
// front are asked for, and the old room stays until the new one has covered it, with its own colour where it has no picture.
import { describe, it, expect } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { useSharedValue } from 'react-native-reanimated';
import { HomeBackdrop } from '@/components/HomeBackdrop';
import { getAnimatedStyle } from './harness/animatedStyle';
import type { HomeMode } from '@/components/homeMenuModel';

const HIDDEN = { includeHiddenElements: true };
const MODES: HomeMode[] = ['online', 'friends', 'offline', 'passAndPlay'];
const mounted = () => MODES.flatMap((mode) => screen.queryAllByTestId(`home-room-${mode}`, HIDDEN).map(() => mode));
const load = async (mode: HomeMode) => {
  await fireEvent(screen.getAllByTestId(`home-room-${mode}`, HIDDEN).at(-1)!, 'load');
};

describe('the home backdrop', () => {
  it("asks only for the chosen mode's picture", async () => {
    await render(<HomeBackdrop mode="friends" />);
    expect(mounted()).toEqual(['friends']);
  });

  it('asks for every picture once home has been still for a while', async () => {
    await render(<HomeBackdrop mode="friends" warm />);
    expect(mounted()).toEqual(MODES);
  });

  it('keeps the old room until the new one has covered it, whether or not its picture comes', async () => {
    const { result } = await renderHook(() => useSharedValue(0));
    const turn = result.current;
    await render(<HomeBackdrop mode="online" turn={turn} />);
    await load('online');
    const seen = (mode: HomeMode) => Number(getAnimatedStyle(screen.getByTestId(`home-wall-${mode}`, HIDDEN)).opacity);
    await act(async () => turn.set(0.4));
    await waitFor(() => expect(seen('friends')).toBeCloseTo(0.4));
    expect(seen('online')).toBe(1);
    await screen.rerender(<HomeBackdrop mode="friends" turn={turn} />);
    expect(mounted()).toEqual(['online', 'friends']);
    await act(async () => turn.set(1));
    await waitFor(() => expect(seen('friends')).toBe(1));
  });

  it('is nothing to a screen reader', async () => {
    await render(<HomeBackdrop mode="online" />);
    expect(screen.queryByTestId('home-room-online')).toBeNull();
  });
});
