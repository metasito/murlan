// tests/native/heldHand.test.tsx — an opponent's hand draws every back it holds, each one flat view
// with its whole 3D transform baked into one `matrix`, flat on one plane where iOS would cut tilted views through each other, and no back goes through a mask view or a blend (plan Q6). The hand
// moves as one, on every platform: each beat ends where it began, a pass lets the hand down, and reduced motion plays none.
import { afterEach, beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import type { TestInstance } from 'test-renderer';
import { useSharedValue } from 'react-native-reanimated';

import { TABLE_AT_REST } from '@/components/table/cardRects';
import { handShift, heldFan } from '@/components/fanGeometry';
import { LAYOUT, OpponentSeat } from './helpers/tableSeat';
import { CardTableProvider, useCardTableValue, type HandPoses } from '@/components/table/useCardRects';
import { setMotionPreference } from '@/lib/accessibility';
import type { Player } from '@/lib/game/gameEngine';
import { getAnimatedStyle } from './harness/animatedStyle';

const at = { x: 0, y: 0 };
const places = { felt: { sx: 1, sy: 1, s: 1, kickAt: at, shakeAt: at }, pile: at, hand: at, handWindow: { x: 0, w: 0 }, seats: { top: { x: 437, y: 40 }, left: { x: 60, y: 200 }, right: { x: 814, y: 200 } } };
const opts = { includeHiddenElements: true };
const player: Player = { id: 'player_1', name: 'Besi', hand: [], type: 'bot' };

const poses: HandPoses = new Map();
function Table({ children }: { children: React.ReactNode }) {
  const value = useCardTableValue(places, useSharedValue(TABLE_AT_REST), poses);
  return <CardTableProvider value={value}>{children}</CardTableProvider>;
}

const masked = (n: TestInstance) => n.queryAll((c) => c.props.maskElement !== undefined || (typeof c.type === 'string' && /mask/i.test(c.type)));
const blended = (n: TestInstance) => n.queryAll((c) => StyleSheet.flatten(c.props.style)?.mixBlendMode !== undefined);
const matrixOf = (back: TestInstance) => (getAnimatedStyle(back) as unknown as { transform: [{ matrix: number[] }] }).transform[0].matrix;
/** The corners a native platform draws of a back: its laid-out box through its own matrix, about its middle. */
function backCorners(back: TestInstance): [number, number][] {
  const { left, top, width: w, height: h } = StyleSheet.flatten(back.props.style) as unknown as { left: number; top: number; width: number; height: number };
  const [ox, oy] = [w / 2, h / 2];
  const m = matrixOf(back);
  return [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]): [number, number] => {
    const [px, py] = [x - ox, y - oy];
    const d = m[3] * px + m[7] * py + m[15];
    return [left + ox + (m[0] * px + m[4] * py + m[12]) / d, top + oy + (m[1] * px + m[5] * py + m[13]) / d];
  });
}

describe("an opponent's hand on native", () => {
  it('darkens every back of a seat that has passed, on the back itself and through no filter', async () => {
    const seat = (passed: boolean) => (
      <Table>
        <OpponentSeat place="left" player={player} isActive={false} cardCount={5} passed={passed} />
      </Table>
    );
    const shades = () =>
      screen.getAllByTestId('seat-back', opts).map((back) => back.queryAll((c) => typeof StyleSheet.flatten(c.props.style)?.backgroundImage === 'string').map((c) => String(StyleSheet.flatten(c.props.style).backgroundImage).match(/rgba\(0,0,0,0\.300\)/g)?.length ?? 0));
    const view = await render(seat(false));
    const before = shades();
    await view.rerender(seat(true));
    expect(shades()).toEqual(before.map(([n]) => [n + 2]));
    expect(StyleSheet.flatten(screen.getByTestId('seat-hand', opts).props.style).filter).toBeUndefined();
    await view.unmount();
  });

  it.each(['top', 'left', 'right'] as const)('draws all of its %s backs where the fan stands them, and none through a mask or a blend', async (side) => {
    for (const count of [1, 13, 18]) {
      const view = await render(
        <Table>
          <OpponentSeat place={side} player={player} isActive={false} cardCount={count} />
        </Table>
      );
      const backs = screen.getAllByTestId('seat-back', opts);
      const fan = heldFan(side, count, LAYOUT.scale);
      expect(backs).toHaveLength(count);
      backs.forEach((back, i) => backCorners(back).flat().forEach((v, k) => expect(v).toBeCloseTo(fan.backs[i].corners.flat()[k], 3)));
      expect(backs.map((b) => [2, 6, 10, 14].map((i) => matrixOf(b)[i]).join() === '0,0,1,0')).toEqual(Array(count).fill(Platform.OS === 'ios'));
      expect([...masked(screen.root as TestInstance), ...blended(screen.root as TestInstance)]).toHaveLength(0);
      await view.unmount();
    }
  });
});

describe("an opponent's hand as things happen to its seat", () => {
  beforeEach(() => void jest.useFakeTimers());
  afterEach(async () => {
    await act(async () => setMotionPreference('system'));
    jest.useRealTimers();
  });

  const seat = (props: { isActive?: boolean; passed?: boolean; cardCount?: number }) => (
    <Table>
      <OpponentSeat place="top" player={player} isActive={false} cardCount={9} {...props} />
    </Table>
  );
  /** How far down the hand is drawn, and how much larger: on iOS its backs are, each in its own matrix, and never a view they stand in. */
  const at4 = (dy: number, s: number) => `${dy.toFixed(4)} ${s.toFixed(4)}`;
  const pose = () => {
    const [{ translateY }, scaled] = (getAnimatedStyle(screen.getByTestId('seat-hand', opts)) as unknown as { transform: [{ translateY: number }, { scaleX: number }?, { scaleY: number }?] }).transform;
    expect(scaled === undefined).toBe(Platform.OS === 'ios');
    const backs = screen.getAllByTestId('seat-back', opts);
    const across = backCorners(backs[0]);
    const [[x0], [x1]] = heldFan('top', backs.length, LAYOUT.scale).backs[0].corners;
    return at4(translateY, scaled?.scaleX ?? (across[1][0] - across[0][0]) / (x1 - x0));
  };
  const wait = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
  const REST = at4(0, 1);
  const LET_DOWN = at4(handShift({ lift: 0, low: 1 }, 1).dy, 1);
  const RAISED = at4(handShift({ lift: 1, low: 0 }, 1).dy, handShift({ lift: 1, low: 0 }, 1).s);
  const EVENTS = [['its turn', { isActive: true }, RAISED], ['a pass', { passed: true }, LET_DOWN], ['a play', { cardCount: 6 }, REST]] as const;

  it.each(EVENTS)('moves for %s and settles exactly where it began, held up while it is on move, let down after a pass', async (_name, change, settled) => {
    const view = await render(seat({}));
    await wait(1000);
    expect(pose()).toBe(REST);
    await view.rerender(seat(change));
    await wait(100);
    expect(pose()).not.toBe(REST);
    await wait(2000);
    expect(pose()).toBe(settled);
  });

  it('settles exactly where it began when a play and then a pass cut its turn\'s beat short', async () => {
    const view = await render(seat({}));
    await wait(1000);
    await view.rerender(seat({ isActive: true }));
    await wait(100);
    const raised = pose();
    await view.rerender(seat({ cardCount: 4 }));
    await wait(16);
    expect(pose()).not.toBe(REST);
    await wait(60);
    expect(pose()).not.toBe(raised);
    await view.rerender(seat({ cardCount: 4, passed: true }));
    await wait(3000);
    expect(pose()).toBe(LET_DOWN);
    await view.rerender(seat({ cardCount: 4 }));
    await wait(1000);
    expect(pose()).toBe(REST);
  });

  it('leaves the throw that empties it the pose it was thrown from', async () => {
    const view = await render(seat({ cardCount: 1 }));
    await wait(1000);
    await view.rerender(seat({ cardCount: 1, isActive: true }));
    await wait(100);
    const raised = poses.get('top')!();
    expect(raised.lift).toBeGreaterThan(0);
    await view.rerender(seat({ cardCount: 0 }));
    expect(screen.queryAllByTestId('seat-hand', opts)).toHaveLength(0);
    expect(poses.get('top')!()).toEqual(raised);
  });

  it.each(EVENTS)('goes for %s at once to where it settles under reduced motion', async (_name, change, settled) => {
    setMotionPreference('on');
    const view = await render(seat({}));
    await view.rerender(seat(change));
    for (let t = 0; t < 1000; t += 50) {
      await wait(50);
      expect(pose()).toBe(settled);
    }
  });
});
