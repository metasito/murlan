// tests/native/seatFinishTrophy.test.tsx — a seat that has gone out shows a
// medal (components/table/medal.tsx) instead
// of its card count. The swap is the whole of what says "finished" — nothing
// asserted it existed before now.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, render, screen, within } from '@testing-library/react-native';
import { medalPicture } from '@/components/table/medal';
import { TeamColor } from '@/lib/theme';

import { t } from '@/lib/i18n';
import { positionLabel } from '@/lib/placement';
import { OpponentSeat } from './helpers/tableSeat';
import type { Player } from '@/lib/game/gameEngine';
import { setMotion } from './harness/env';

const player = (finishPosition?: number): Player => ({
  id: 'player_1',
  name: 'Besi',
  hand: [],
  type: 'human',
  finishPosition,
});

beforeEach(() => setMotion('on'));

describe('the finished-seat trophy', () => {
  it('shows a trophy in place of the count once the seat has gone out', async () => {
    const r = await render(<OpponentSeat place="top" player={player(1)} isActive={false} cardCount={0} />);
    expect(screen.getByTestId('seat-finish-trophy', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByLabelText(t('seat.finishedA11yLabel', { position: positionLabel(1, t) }))).toBeTruthy();
    await r.unmount();
  });

  it.each([1, 2, 3])('strikes place %i in its own metal, not the dark one of a last place', async (place) => {
    const r = await render(<OpponentSeat place="left" player={player(place)} isActive={false} cardCount={0} />);
    const trophy = screen.getByTestId('seat-finish-trophy', { includeHiddenElements: true });
    expect(trophy.props.source).toBe(medalPicture(place, 4));
    expect(medalPicture(place, 4)).not.toBe(medalPicture(place, place));
    expect(screen.queryByTestId('seat-card-count', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByLabelText(t('seat.finishedA11yLabel', { position: positionLabel(place, t) }))).toBeTruthy();
    await r.unmount();
  });

  it.each([2, 3, 4])('of %i seats, strikes every place but the last', async (seats) => {
    for (let place = 1; place <= seats; place++) {
      const r = await render(<OpponentSeat place="left" player={player(place)} seats={seats} isActive={false} cardCount={0} />);
      expect(screen.queryAllByTestId('seat-finish-trophy', { includeHiddenElements: true })).toHaveLength(place < seats ? 1 : 0);
      await r.unmount();
    }
  });

  it('names a place past the podium in the bubble, with no medal', async () => {
    const r = await render(<OpponentSeat place="left" player={player(4)} isActive={false} cardCount={0} />);
    expect(screen.queryByTestId('seat-finish-trophy', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByTestId('seat-finish-place', { includeHiddenElements: true }).props.children).toBe(t('result.position4'));
    await r.unmount();
  });

  it('writes the place until a medal that could not be fetched has come', async () => {
    jest.useFakeTimers();
    const r = await render(<OpponentSeat place="left" player={player(2)} isActive={false} cardCount={0} />);
    const trophy = () => screen.getByTestId('seat-finish-trophy', { includeHiddenElements: true });
    const plain = () => screen.queryByTestId('seat-finish-trophy-plain', { includeHiddenElements: true });
    await act(async () => trophy().props.onError());
    expect(within(plain()!).getByText('2', { includeHiddenElements: true })).toBeTruthy();
    await act(async () => jest.advanceTimersByTime(2000));
    await act(async () => trophy().props.onLoad());
    expect(plain()).toBeNull();
    await r.unmount();
    jest.useRealTimers();
  });

  it('shows no count while a seat holds nothing yet, as before its first dealt card lands', async () => {
    const r = await render(<OpponentSeat place="top" player={player(undefined)} isActive={false} cardCount={0} />);
    expect(screen.queryByTestId('seat-card-count', { includeHiddenElements: true })).toBeNull();
    await r.unmount();
  });

  it('rings a team seat in its team colour, inside the disc', async () => {
    const r = await render(<OpponentSeat place="top" player={{ ...player(undefined), team: 'B' }} isActive={false} cardCount={5} />);
    const ring = screen.getByTestId('seat-team-ring', { includeHiddenElements: true });
    expect(StyleSheet.flatten(ring.props.style).borderColor).toBe(TeamColor.B);
    await r.unmount();
    const solo = await render(<OpponentSeat place="top" player={player(undefined)} isActive={false} cardCount={5} />);
    expect(screen.queryByTestId('seat-team-ring', { includeHiddenElements: true })).toBeNull();
    await solo.unmount();
  });

  it('shows the card count, not a trophy, while the seat is still playing', async () => {
    const r = await render(<OpponentSeat place="top" player={player(undefined)} isActive={false} cardCount={5} />);
    expect(screen.queryByTestId('seat-finish-trophy')).toBeNull();
    expect(screen.getByText('5')).toBeVisible();
    await r.unmount();
  });

  it('keeps the count and backs of a seat placed last while still holding cards', async () => {
    const r = await render(<OpponentSeat place="top" player={player(4)} isActive={false} cardCount={4} />);
    expect(screen.queryByTestId('seat-finish-trophy')).toBeNull();
    expect(screen.getByText('4')).toBeVisible();
    expect(screen.queryAllByTestId('seat-back', { includeHiddenElements: true }).length).toBeGreaterThan(0);
    await r.unmount();
  });

  it('keeps the count and backs of a side seat placed last', async () => {
    const r = await render(<OpponentSeat place="left" player={player(4)} isActive={false} cardCount={3} />);
    expect(screen.queryByTestId('seat-finish-trophy')).toBeNull();
    expect(screen.getByText('3')).toBeVisible();
    expect(screen.queryAllByTestId('seat-back', { includeHiddenElements: true }).length).toBeGreaterThan(0);
    await r.unmount();
  });
});
