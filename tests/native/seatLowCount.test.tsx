import { describe, it, expect, beforeEach } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';

import { OpponentSeat } from './helpers/tableSeat';
import { LastCard } from '@/lib/theme';
import type { Player } from '@/lib/game/gameEngine';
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
