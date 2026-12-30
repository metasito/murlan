// tests/native/seatReconnectClock.test.tsx — #850 clauses 1-2: the time a seat's player has to come
// back in runs down round its medal for the whole grace, from the server's own `seconds`, and a seat
// a bot plays says so to a reader. Mounted directly, as tests/native/seatDimming.test.tsx does.
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';

import { getAnimatedStyle } from './harness/animatedStyle';
import { OpponentSeat } from './helpers/tableSeat';
import type { Player } from '@/lib/game/gameEngine';
import { t } from '@/lib/i18n';
import { setMotion } from './harness/env';

const player: Player = { id: 'player_1', name: 'Besi', hand: [], type: 'human' };
const HIDDEN = { includeHiddenElements: true };
const seat = (props: Partial<React.ComponentProps<typeof OpponentSeat>>) => <OpponentSeat place="top" player={player} isActive={false} cardCount={5} {...props} />;

/** How far the ring has run, in degrees over both its parts. */
const run = () =>
  ['seat-turn-clock-first', 'seat-turn-clock-last'].reduce((sum, id) => {
    const { transform } = getAnimatedStyle(screen.getByTestId(id, HIDDEN)) as { transform: { rotate: string }[] };
    return sum + parseFloat(transform[0].rotate);
  }, 0);
const advance = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

beforeEach(async () => {
  jest.useFakeTimers();
  await setMotion('off');
});
afterEach(() => void jest.useRealTimers());

describe("a seat's time to come back in (#850 clause 1)", () => {
  it('runs from the whole ring to nothing over the seconds the server gave, with no push of its own', async () => {
    const r = await render(seat({ reconnecting: { seconds: 10, resetKey: 'a' } }));
    expect(screen.getByTestId('seat-away-clock', HIDDEN)).toBeTruthy();
    await advance(32);
    const start = run();
    await advance(5000);
    const half = run();
    await advance(4900);
    const end = run();
    await advance(5000);
    expect(start).toBeLessThan(half / 10);
    expect(half).toBeGreaterThan(end * 0.4);
    expect(half).toBeLessThan(end * 0.6);
    expect(run()).toBeLessThan(end * 1.05);
    await r.unmount();
  });

  it('a fresh resetKey restarts from the new seconds, proving there is no clock of its own', async () => {
    const r = await render(seat({ reconnecting: { seconds: 20, resetKey: 'first' } }));
    await advance(15000);
    const late = run();
    await r.rerender(seat({ reconnecting: { seconds: 20, resetKey: 'second' } }));
    await advance(32);
    expect(run()).toBeLessThan(late / 10);
    await r.unmount();
  });

  it('is read out by the name of who is on the way back', async () => {
    const r = await render(seat({ reconnecting: { seconds: 47, resetKey: 'a' } }));
    expect(screen.getByTestId('seat-reconnect-chip').props.accessibilityLabel).toBe(t('gameTable.seatReconnecting', { username: 'Besi' }));
    await r.unmount();
  });

  it('says in words that the line dropped, over a pass, until the player is back', async () => {
    const word = () => screen.queryAllByText(t('seat.offline'), HIDDEN).length;
    const passed = () => screen.queryAllByText(t('gameShared.passedLabel'), HIDDEN).length;
    const r = await render(seat({ passed: true }));
    expect([word(), passed()]).toEqual([0, 1]);
    await r.rerender(seat({ passed: true, reconnecting: { seconds: 60, resetKey: 'a' } }));
    expect([word(), passed()]).toEqual([1, 0]);
    await r.rerender(seat({ passed: true }));
    expect(word()).toBe(0);
    await r.unmount();
  });

  it('draws nothing for a seat with no grace running', async () => {
    const r = await render(seat({}));
    expect(screen.queryByTestId('seat-away-clock', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('seat-reconnect-chip')).toBeNull();
    await r.unmount();
  });
});

describe('a vacated seat (#850 clause 2)', () => {
  it('is named through t(), never server-written text', async () => {
    const r = await render(seat({ vacated: true }));
    expect(screen.getByTestId('seat-vacated-chip').props.accessibilityLabel).toBe(t('server.PLAYER_LEFT_BOT_TAKEOVER', { username: 'Besi' }));
    await r.unmount();
  });

  it('a reconnecting seat outranks its own vacated state — they never show at once', async () => {
    const r = await render(seat({ vacated: true, reconnecting: { seconds: 12, resetKey: 'x' } }));
    expect(screen.getByTestId('seat-reconnect-chip')).toBeTruthy();
    expect(screen.queryByTestId('seat-vacated-chip')).toBeNull();
    await r.unmount();
  });
});
