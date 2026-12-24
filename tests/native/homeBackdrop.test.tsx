// tests/native/homeBackdrop.test.tsx — the home menu's room: one picture asked for at a time, and
// the old one kept until the new one has covered it, with its own colour where it has no picture.
import { describe, it, expect } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { HomeBackdrop } from '@/components/HomeBackdrop';
import type { HomeMode } from '@/components/homeMenuModel';

const HIDDEN = { includeHiddenElements: true };
const MODES: HomeMode[] = ['online', 'friends', 'offline', 'passAndPlay'];
const mounted = () => MODES.flatMap((mode) => screen.queryAllByTestId(`home-room-${mode}`, HIDDEN).map(() => mode));
const load = async (mode: HomeMode) => {
  await fireEvent(screen.getAllByTestId(`home-room-${mode}`, HIDDEN).at(-1)!, 'load');
};
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 900)));

describe('the home backdrop', () => {
  it("asks only for the chosen mode's picture", async () => {
    await render(<HomeBackdrop mode="friends" />);
    expect(mounted()).toEqual(['friends']);
  });

  it('keeps the old room until the new one has covered it, whether or not its picture comes', async () => {
    await render(<HomeBackdrop mode="online" />);
    await load('online');
    await screen.rerender(<HomeBackdrop mode="offline" />);
    expect(mounted()).toEqual(['online', 'offline']);
    await settle();
    expect(mounted()).toEqual(['offline']);
  });

  it('ends on the last mode chosen when an earlier picture arrives late', async () => {
    await render(<HomeBackdrop mode="online" />);
    await load('online');
    await screen.rerender(<HomeBackdrop mode="friends" />);
    await screen.rerender(<HomeBackdrop mode="passAndPlay" />);
    await load('passAndPlay');
    await settle();
    expect(mounted()).toEqual(['passAndPlay']);
  });

  it('is nothing to a screen reader', async () => {
    await render(<HomeBackdrop mode="online" />);
    expect(screen.queryByTestId('home-room-online')).toBeNull();
  });
});
