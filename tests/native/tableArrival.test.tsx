// tests/native/tableArrival.test.tsx — a table opened out of a room brings the room with it for one camera
// move; opened any other way, or with motion reduced, it simply stands.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';
import { ARRIVAL_FOR, bringToTable } from '@/components/table/arrivalModel';
import { getAnimatedStyle } from './harness/animatedStyle';
import { setMotion } from './harness/env';
import { along, frame, table, type Pose } from './helpers/dealTable';

const HIDDEN = { includeHiddenElements: true };
const room = () => screen.queryByTestId('leaving-room', HIDDEN);
const topSeat = () => getAnimatedStyle(screen.getByTestId('top-seat', HIDDEN)) as Pose;
const fromRoom = () => bringToTable({ mode: 'offline', seats: [0, 1, 2, 3].map((i) => ({ x: 424 + 97 * i, y: 99, w: 84 })) });

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('a table opened out of a room', () => {
  it('starts with the room over it and nobody seated, and ends with everyone in their place and the room gone', async () => {
    fromRoom();
    const r = await render(table());
    expect(room()).not.toBeNull();
    await frame();
    expect(topSeat().opacity).toBe(0);
    const written = ['key-comes', 'seat-line'];
    const shown = () => written.flatMap((id) => screen.getAllByTestId(id, HIDDEN).map((node) => (getAnimatedStyle(node) as { opacity: number }).opacity));
    expect(shown()).toEqual(Array(4).fill(0));
    expect((getAnimatedStyle(screen.getByTestId('hand-slot', HIDDEN)) as { opacity: number }).opacity).toBe(1);
    for (let t = 0; t < ARRIVAL_FOR + 128; t += 16) await frame();
    expect(room()).toBeNull();
    expect(shown()).toEqual(Array(4).fill(1));
    const seat = topSeat();
    expect(seat.opacity).toBe(1);
    expect(along(seat, 'translateX')).toBeCloseTo(0);
    expect(along(seat, 'translateY')).toBeCloseTo(0);
    expect(along(seat, 'scale')).toBe(1);
    await r.unmount();
  });

  it('brings it to that table only', async () => {
    fromRoom();
    const first = await render(table());
    await first.unmount();
    const next = await render(table());
    expect(room()).toBeNull();
    await next.unmount();
  });
});

describe('a table that simply stands', () => {
  it('has no room over it, opened by its address', async () => {
    const r = await render(table());
    expect(room()).toBeNull();
    await r.unmount();
  });

  it('has none with motion reduced', async () => {
    await act(async () => setMotion('on'));
    fromRoom();
    const r = await render(table());
    expect(room()).toBeNull();
    await r.unmount();
  });
});
