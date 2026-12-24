// tests/native/heldHand.test.tsx — an opponent's hand draws every back it holds, each one flat view turned about the
// hand's grip, and no back goes through a mask view or a blend (plan Q6). The hand
// moves as one, on every platform: each beat ends where it began, and reduced motion plays none.
import { afterEach, beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import type { TestInstance } from 'test-renderer';
import { useSharedValue } from 'react-native-reanimated';

import { TABLE_AT_REST } from '@/components/table/cardRects';
import { heldFan } from '@/components/fanGeometry';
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
/** The corners a platform draws of a back: its laid-out box, turned about its own origin. */
function backCorners(back: TestInstance): [number, number][] {
  const box = StyleSheet.flatten(back.props.style) as unknown as { left: number; top: number; width: number; height: number; transform: [{ rotate: string }]; transformOrigin: [number, number, number] };
  const { left, top, width: w, height: h, transformOrigin: [ox, oy] } = box;
  const turn = (parseFloat(box.transform[0].rotate) * Math.PI) / 180;
  return [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => {
    const [px, py] = [x - ox, y - oy];
    return [left + ox + px * Math.cos(turn) - py * Math.sin(turn), top + oy + px * Math.sin(turn) + py * Math.cos(turn)];
  });
}

describe("an opponent's hand on native", () => {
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
  const pose = () => JSON.stringify((getAnimatedStyle(screen.getByTestId('seat-hand', opts)) as { transform: object[] }).transform);
  const wait = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
  const REST = '[{"scaleX":1},{"scaleY":1}]';
  const EVENTS = [['its turn', { isActive: true }], ['a pass', { passed: true }], ['a play', { cardCount: 6 }]] as const;

  it.each(EVENTS)('moves for %s and settles exactly where it began', async (_name, change) => {
    const view = await render(seat({}));
    await wait(1000);
    expect(pose()).toBe(REST);
    await view.rerender(seat(change));
    await wait(100);
    expect(pose()).not.toBe(REST);
    await wait(2000);
    expect(pose()).toBe(REST);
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
    expect(pose()).toBe(REST);
    await view.rerender(seat({ cardCount: 4, isActive: true }));
    await wait(100);
    expect(pose()).not.toBe(REST);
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

  it.each(EVENTS)('stays still for %s under reduced motion', async (_name, change) => {
    setMotionPreference('on');
    const view = await render(seat({}));
    await view.rerender(seat(change));
    for (let t = 0; t < 1000; t += 50) {
      await wait(50);
      expect(pose()).toBe(REST);
    }
  });
});
