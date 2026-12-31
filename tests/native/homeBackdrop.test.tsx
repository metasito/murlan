// tests/native/homeBackdrop.test.tsx — the home menu's room: only the pictures that have been in
// front are asked for, and the old room stays until the new one has covered it, with its own colour where it has no picture.
import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { Dimensions, PixelRatio } from 'react-native';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react-native';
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

  it('shows its picture in every copy of a room that stood there before any had one', async () => {
    await render(<><HomeBackdrop mode="passAndPlay" /><HomeBackdrop mode="passAndPlay" /></>);
    const pictures = () => screen.getAllByTestId('home-room-passAndPlay', HIDDEN);
    await fireEvent(pictures()[0]!, 'load');
    await fireEvent(pictures()[1]!, 'load');
    for (const at of [0, 1]) await waitFor(() => expect(Number(getAnimatedStyle(pictures()[at]!).opacity)).toBe(1));
  });

  it("draws a phone's wall from the small picture however many pixels it is drawn over", async () => {
    await render(<HomeBackdrop mode="online" />);
    const source = () => screen.getByTestId('home-room-online', HIDDEN).props.source;
    const small = source();
    await screen.unmount();
    jest.spyOn(PixelRatio, 'get').mockReturnValue(4);
    await render(<HomeBackdrop mode="online" />);
    expect(source()).toEqual(small);
    jest.restoreAllMocks();
  });

  it('keeps only the walls in sight large on a tablet, each standing until its other copy has come', async () => {
    jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 1376, height: 1032, scale: 2, fontScale: 1 });
    const view = await render(<HomeBackdrop mode="online" warm />);
    const wall = (mode: string) => within(screen.getByTestId(`home-wall-${mode}`, HIDDEN));
    const drawn = (mode: string) => wall(mode).getByTestId(`home-room-${mode}`, HIDDEN);
    /** Every wall drawn, and each copy still standing under another. */
    const copies = () => JSON.stringify(screen.toJSON()).split('"stretch"').length - 1;
    const large = drawn('online').props.source;
    const small = drawn('friends').props.source;
    await view.rerender(<HomeBackdrop mode="friends" warm />);
    expect(drawn('friends').props.source).not.toEqual(small);
    expect(copies()).toBe(MODES.length + 1);
    await fireEvent(drawn('friends'), 'load');
    expect(copies()).toBe(MODES.length);
    await view.rerender(<HomeBackdrop mode="passAndPlay" warm />);
    expect(drawn('online').props.source).not.toEqual(large);
    jest.restoreAllMocks();
  });

  it("draws a tablet's wall from the large picture", async () => {
    await render(<HomeBackdrop mode="online" />);
    const source = () => screen.getByTestId('home-room-online', HIDDEN).props.source;
    const small = source();
    await screen.unmount();
    jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 1376, height: 1032, scale: 2, fontScale: 1 });
    await render(<HomeBackdrop mode="online" />);
    expect(source()).not.toEqual(small);
    jest.restoreAllMocks();
  });

  it('is nothing to a screen reader', async () => {
    await render(<HomeBackdrop mode="online" />);
    expect(screen.queryByTestId('home-room-online')).toBeNull();
  });
});
