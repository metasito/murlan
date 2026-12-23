// tests/native/shadowSprites.test.tsx — the felt draws card shadows and glow from pre-blurred sprites: no blur at draw time, one Atlas per pass.
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React from 'react';
import { render } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';

import type { CardRect, CardRects } from '@/components/table/cardRects';
import { TABLE_AT_REST } from '@/components/table/cardRects';
import { inPath, shadowKind, type ShadowPath } from '@/components/table/cardShadows';
import { cardContacts } from '@/components/table/feltReady';
import { FeltCanvas } from '@/components/table/feltCanvas';
import { TABLE_CENTRE, restingLamp, steppedLamp } from '@/components/table/lampRig';
import type { CardTable } from '@/components/table/useCardRects';
import { FeltGradient } from '@/lib/tokens';
import { frames } from './helpers/exchangeLegs';

type Op = { op: string; args: unknown[] };
type Paint = { mask: unknown };
const mockSkia = { blurs: 0, felt: [] as Op[], baked: [] as Op[], pictures: [] as { value: { ops: Op[] } }[] };

jest.mock('@shopify/react-native-skia', () => {
  const R = require('react') as typeof import('react');
  const call: object = new Proxy(function () {}, { get: (_, key) => (key === 'then' ? undefined : call), apply: () => call });
  const recording = (...into: Op[][]) => new Proxy({}, { get: (_, op: string) => (...args: unknown[]) => into.forEach((ops) => ops.push({ op, args })) });
  const paint = () => {
    const p: Paint = { mask: null };
    return new Proxy(p, { get: (t, key) => (key === 'setMaskFilter' ? (m: unknown) => void (t.mask = m) : key in t ? t[key as keyof Paint] : () => {}) });
  };
  const recorder = () => {
    let ops: Op[] = [];
    return {
      beginRecording: () => ((ops = []), recording(ops, mockSkia.felt)),
      finishRecordingAsPicture: () => ({ ops, dispose: () => {} }),
      dispose: () => {},
    };
  };
  const surface = () => ({
    getCanvas: () => recording(mockSkia.baked),
    flush: () => {},
    dispose: () => {},
    makeImageSnapshot: () => ({ dispose: () => {}, makeNonTextureImage: () => ({ dispose: () => {} }), width: () => 1, height: () => 1 }),
  });
  const own: Record<string, unknown> = {
    Surface: { Make: surface, MakeOffscreen: () => null },
    MaskFilter: { MakeBlur: () => (mockSkia.blurs++, { dispose: () => {} }) },
    Paint: paint,
    PictureRecorder: recorder,
  };
  const Skia = new Proxy(call, { get: (_, key: string) => (key in own ? own[key] : call) });
  const element = ({ children }: { children?: React.ReactNode }) => R.createElement(R.Fragment, null, children);
  const Picture = ({ picture }: { picture: { value: { ops: Op[] } } }) => (mockSkia.pictures.push(picture), null);
  return new Proxy({ Skia, PaintStyle: {}, useCanvasRef: () => R.useRef(null) } as Record<string | symbol, unknown>, {
    get: (known, key) => (key === '__esModule' ? true : key === 'Picture' ? Picture : key in known ? known[key] : element),
  });
});

const rect = (over: Partial<CardRect> = {}): CardRect => ({ x: 200, y: 200, w: 64, h: 90, rot: 0, back: false, lift: 0, glow: 0, seen: 1, ...over });
const blurred = (ops: Op[]) => ops.filter(({ args }) => args.some((a) => (a as Paint | null)?.mask)).map(({ op }) => op);

beforeEach(() => {
  jest.useFakeTimers();
  Object.assign(mockSkia, { blurs: 0, felt: [], baked: [], pictures: [] });
});
afterEach(() => {
  jest.useRealTimers();
});

const at = { x: 0, y: 0 };
const feltAt = (s: number) => ({ sx: 1, sy: 1, s, kickAt: at, shakeAt: at });
const tableOf = (rects: CardTable['rects'], s = 1) =>
  ({ rects, felt: feltAt(s), motion: makeMutable(TABLE_AT_REST), pile: at, hand: { x: 437, y: 0 }, seats: {} }) as unknown as CardTable;

describe('the felt card shadows and glow', () => {
  it('redraw nothing for a hand moving off the felt while another card glows, and redraw the glow when it changes', async () => {
    const aloft = (x: number) => rect({ x, y: 60, w: 40, h: 56, back: true, shadow: { x: 0, y: 0, w: 0, h: 0, rot: 0 } });
    const rects = makeMutable<CardRects>({ 'hand:a': rect({ y: 330, glow: 1 }), 'fan:top:0': aloft(400) });
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const now = steppedLamp(lamp).now;
    const felt = (s: number) => <FeltCanvas lamp={lamp} now={now} sx={1} sy={1} stops={FeltGradient} cards={tableOf(rects, s)} />;
    const drawnOver = async (change: () => unknown, ms = 64) => {
      mockSkia.felt.length = 0;
      await change();
      await frames(ms);
      const drawn = mockSkia.felt.filter(({ op }) => op === 'drawAtlas');
      return { all: drawn.length, glow: drawn.filter(({ args }) => args[5]).length };
    };
    const view = await render(felt(1));
    expect((await drawnOver(() => {})).glow).toBeGreaterThan(0);

    let beat = 0;
    const moved = await drawnOver(() => frames(160, () => void (rects.value = { ...rects.value, 'fan:top:0': aloft(400 + ++beat) })));
    expect(beat).toBeGreaterThan(0);
    expect(moved.all).toBe(0);

    for (const change of [{ glow: 0.5 }, { glow: 1, x: 210 }]) {
      expect((await drawnOver(() => void (rects.value = { ...rects.value, 'hand:a': rect({ y: 330, ...change }) }))).glow).toBe(1);
    }
    expect((await drawnOver(() => view.rerender(felt(2)))).glow).toBe(1);
    await view.unmount();
  });

  it('blur nothing while cards move, and draw each pass in one Atlas call over all its cards', async () => {
    const cards: CardRects = {
      'pile:a': rect({ glow: 1 }),
      'pile:b': rect({ x: 230, rot: 8 }),
      'pile:c': rect({ x: 400, back: true }),
      'hand:d': rect({ x: 500, y: 330, seen: 0.4 }),
      'fan:top:0': rect({ x: 400, y: 60, w: 40, h: 56, back: true }),
      'fan:top:1': rect({ x: 420, y: 60, w: 40, h: 56, back: true }),
    };
    const rects = makeMutable<CardRects>(cards);
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={tableOf(rects)} />);
    await frames(48);

    const blursAtRest = mockSkia.blurs;
    const bakedAtRest = mockSkia.baked.length;
    mockSkia.felt.length = 0;
    let moves = 0;
    await frames(160, () => {
      moves++;
      rects.value = { ...rects.value, 'pile:a': rect({ glow: 1, x: 200 + moves, rot: moves }), 'fan:top:1': rect({ x: 420 + moves, y: 60, w: 40, h: 56, back: true }) };
    });
    await frames(32);

    expect(moves).toBeGreaterThan(0);
    expect(mockSkia.felt.length).toBeGreaterThan(0);
    expect(blurred(mockSkia.felt)).toEqual([]);
    expect(mockSkia.blurs - blursAtRest).toBe(0);
    expect(mockSkia.baked.length - bakedAtRest).toBe(0);

    const drawnBy = (path: ShadowPath) => Object.keys(cards).filter((key) => inPath(path, shadowKind(key, cards[key]))).length;
    const owed = [1, drawnBy('cast'), cardContacts().felt.reduce((n, path) => n + drawnBy(path), 0)];
    const pictures = [...new Set(mockSkia.pictures)].map((p) => p.value.ops);
    expect(owed.every((n) => n > 0)).toBe(true);
    expect(pictures.map((ops) => ops.map(({ op }) => op))).toEqual(owed.map(() => ['drawAtlas']));
    expect(pictures.map((ops) => (ops[0].args[2] as unknown[]).length)).toEqual(owed);
    await view.unmount();
  });
});
