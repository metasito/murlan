// tests/native/heldHand.test.tsx — on iOS and Android an opponent's hand draws every back it holds, each one flat view
// with its whole 3D transform baked into one `matrix` and flat on one plane, as iOS cuts tilted views through each other, and no back goes through a mask view or a blend (plan Q6). The hand
// moves as one, on every platform: each beat ends where it began, and reduced motion plays none.
import { afterEach, beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import type { TestInstance } from 'test-renderer';
import { makeMutable, useSharedValue, type SharedValue } from 'react-native-reanimated';

import { CardView } from '@/components/CardView';
import { TABLE_AT_REST, type CardRect, type CardRects } from '@/components/table/cardRects';
import type { GlossLight } from '@/components/table/cardGloss';
import { heldFan } from '@/components/fanGeometry';
import { OpponentSeat } from '@/components/table/seats';
import { CardTableProvider, useCardTableValue, type HandPoses, type OwnedRects } from '@/components/table/useCardRects';
import { setMotionPreference } from '@/lib/accessibility';
import type { Card, Player } from '@/lib/game/gameEngine';
import { getAnimatedStyle } from './harness/animatedStyle';

const at = { x: 0, y: 0 };
const places = { felt: { sx: 1, sy: 1, s: 1, kickAt: at, shakeAt: at }, pile: at, hand: at, handWindow: { x: 0, w: 0 }, seats: { top: { x: 437, y: 40 }, left: { x: 60, y: 200 }, right: { x: 814, y: 200 } } };
const opts = { includeHiddenElements: true };
const PER_BACK_GLOSS = /^card-(gloss|foil)/;
const player: Player = { id: 'player_1', name: 'Besi', hand: [], type: 'bot' };
const CARD: Card = { id: '3_spades', rank: '3', suit: 'spades', isJoker: false };

const poses: HandPoses = new Map();
function Table({ light, children }: { light: SharedValue<GlossLight>; children: React.ReactNode }) {
  const value = useCardTableValue(places, useSharedValue(TABLE_AT_REST), light, useSharedValue(0.75), poses);
  return <CardTableProvider value={value}>{children}</CardTableProvider>;
}

const masked = (n: TestInstance) => n.queryAll((c) => c.props.maskElement !== undefined || (typeof c.type === 'string' && /mask/i.test(c.type)));
const blended = (n: TestInstance) => n.queryAll((c) => StyleSheet.flatten(c.props.style)?.mixBlendMode !== undefined);
/** `card_back` art's size in points. React Native lays a static image out at this wherever its style names none, before any inset (`Image.ios.js`, `Image.android.js`). */
const ART = { width: 54, height: 96 };
type Length = number | `${number}%`;
/** The corners a native platform draws of a back's art: its laid-out box through the back's own matrix, about its origin. */
function artCorners(back: TestInstance): [number, number][] {
  const box = StyleSheet.flatten(back.props.style) as unknown as { width: number; height: number; transform: [{ matrix: number[] }]; transformOrigin: [number, number, number] };
  const [image] = back.queryAll((c) => c.type === 'Image');
  const style = { ...ART, ...(StyleSheet.flatten(image.props.style) as { left: number; top: number; width?: Length; height?: Length }) };
  const long = (v: Length, whole: number) => (typeof v === 'number' ? v : (parseFloat(v) / 100) * whole);
  const [w, h] = [long(style.width, box.width), long(style.height, box.height)];
  const [m, [ox, oy]] = [box.transform[0].matrix, box.transformOrigin];
  return [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]): [number, number] => {
    const [px, py] = [style.left + x - ox, style.top + y - oy];
    const d = m[3] * px + m[7] * py + m[15];
    return [(m[0] * px + m[4] * py + m[12]) / d, (m[1] * px + m[5] * py + m[13]) / d];
  });
}
const light = () => makeMutable<GlossLight>({ lx: 437, ly: 140, level: 0.75, r: 1, t: 0 });

describe("an opponent's hand on native", () => {
  it.each(['top', 'left', 'right'] as const)('draws all of its %s backs, each one baked matrix and no gloss of its own', async (side) => {
    for (const count of [1, 13, 18]) {
      const view = await render(
        <Table light={light()}>
          <OpponentSeat place={side} player={player} isActive={false} cardCount={count} />
        </Table>
      );
      const backs = screen.getAllByTestId('seat-back', opts);
      const matrices = backs.map((b) => StyleSheet.flatten(b.props.style)?.transform?.[0]?.matrix as number[] | undefined);
      const perBack = backs.flatMap((b) => b.queryAll((c) => typeof c.props.testID === 'string' && PER_BACK_GLOSS.test(c.props.testID)));
      expect({ backs: backs.length, baked: matrices.filter((m) => m?.length === 16 && m.every(Number.isFinite) && ([m[2], m[6], m[10], m[14]].join() === '0,0,1,0') === (Platform.OS === 'ios')).length, perBack: perBack.length }).toEqual({ backs: count, baked: count, perBack: 0 });
      expect([...masked(screen.root as TestInstance), ...blended(screen.root as TestInstance)]).toHaveLength(0);
      await view.unmount();
    }
  });

  it.each(['top', 'left', 'right'] as const)("draws each %s back's art on the corners the web draws it at", async (side) => {
    const view = await render(
      <Table light={light()}>
        <OpponentSeat place={side} player={player} isActive={false} cardCount={13} />
      </Table>
    );
    const backs = screen.getAllByTestId('seat-back', opts);
    const scale = (StyleSheet.flatten(backs[0].props.style) as { width: number }).width / heldFan(side, 13, 1).backs[0].w;
    const fan = heldFan(side, 13, scale);
    expect(backs).toHaveLength(13);
    backs.forEach((back, i) => artCorners(back).flat().forEach((v, k) => expect(v).toBeCloseTo(fan.backs[i].corners.flat()[k], 3)));
    await view.unmount();
  });

  it('glints a back in flight from its baked sprite, through no mask view and no blend', async () => {
    const rects = makeMutable<CardRects>({ 'deal:0': { x: 437, y: 300, w: 40, h: 58, rot: 0, back: true, lift: 0, glow: 0, seen: 1 } as CardRect }) as unknown as OwnedRects;
    const view = await render(
      <Table light={light()}>
        <CardView card={CARD} faceDown rectKey="deal:0" rects={rects} />
      </Table>
    );
    const glint = screen.getByTestId('card-foil-glint', opts);
    expect({ masked: masked(glint).length, blended: blended(glint).length }).toEqual({ masked: 0, blended: 0 });
    await view.unmount();
  });
});

describe("an opponent's hand as things happen to its seat", () => {
  beforeEach(() => void jest.useFakeTimers());
  afterEach(async () => {
    await act(async () => setMotionPreference('system'));
    jest.useRealTimers();
  });

  const seat = (props: { isActive?: boolean; passed?: boolean; cardCount?: number }) => (
    <Table light={light()}>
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
