// tests/native/feltAtRest.test.tsx — the felt bakes its weave once per size, lights it while the lamp moves,
// and a settled lamp's sway costs it no lighting (#1962, rule 51).
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React from 'react';
import { PixelRatio, StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';

import { TABLE_AT_REST } from '@/components/table/cardRects';
import { FeltCanvas } from '@/components/table/feltCanvas';
import { WEAVE_PLANES } from '@/components/table/feltShader';
import { DESIGN, LAMP_TARGETS, TABLE_CENTRE, lampControls, restingLamp, stepLamp, steppedLamp, type Lamp } from '@/components/table/lampRig';
import type { CardTable } from '@/components/table/useCardRects';
import { setMotionPreference } from '@/lib/accessibility';
import { FeltGradient, Motion } from '@/lib/tokens';
import { frames } from './helpers/exchangeLegs';

type Kind = 'weave' | 'lit' | 'cloth' | '';
type Layer = { kind: 'rest' | 'hand' | 'lit' | 'live'; planes: boolean; opacity?: { value: number }; uniforms?: { value: { uW?: number } } };
const mock = {
  bakes: [] as { size: [number, number]; kind: Kind }[],
  drawing: '' as Kind,
  layers: new Set<Layer>(),
  images: [] as { dispose: jest.Mock; texture: boolean; dead: boolean; baked: boolean; kind: Kind }[],
  centre: [20, 120, 60, 255] as number[] | null,
  blank: '' as Kind,
};

jest.mock('@shopify/react-native-skia', () => {
  const R = require('react') as typeof import('react');
  const { View } = require('react-native') as typeof import('react-native');
  const call: object = new Proxy(function () {}, { get: (_, key) => (key === 'then' ? undefined : call), apply: () => call });
  const element = ({ children }: { children?: React.ReactNode }) => R.createElement(R.Fragment, null, children);
  const surface = (gpu: boolean, bake?: { kind: Kind }) => {
    const owned: { dead: boolean }[] = [];
    const make = (texture: boolean) => {
      if (bake && texture) bake.kind = mock.drawing;
      const image = {
        texture,
        baked: gpu,
        kind: gpu ? mock.drawing : ('' as Kind),
        dead: false,
        dispose: jest.fn(),
        makeNonTextureImage: () => make(false),
        makeShaderOptions: () => call,
        width: () => 874,
        height: () => 402,
        readPixels: () => (mock.centre ? new Uint8Array(image.dead || (mock.blank && image.kind === mock.blank) ? [0, 0, 0, 0] : mock.centre) : null),
      };
      mock.images.push(image);
      if (texture) owned.push(image);
      return image;
    };
    return { getCanvas: () => call, flush: () => {}, dispose: () => owned.forEach((i) => (i.dead = true)), makeImageSnapshot: () => make(gpu) };
  };
  const Skia = new Proxy(call, {
    get: (_, key) =>
      key === 'Surface'
        ? { Make: () => surface(false), MakeOffscreen: (w: number, h: number) => {
              const bake = { size: [w, h] as [number, number], kind: '' as Kind };
              mock.bakes.push(bake);
              return surface(true, bake);
            } }
        : key === 'RuntimeEffect'
          ? {
              Make: (sksl: string) => ({
                sksl,
                makeShader: () => ((mock.drawing = sksl.includes('uPlane') ? 'weave' : 'cloth'), call),
                makeShaderWithChildren: () => ((mock.drawing = sksl.includes('uG0') ? 'lit' : ''), call),
              }),
            }
          : call,
  });
  // A felt layer is a Rect filled by one shader, drawn at the Rect's opacity.
  const Rect = ({ opacity, children }: { opacity?: { value: number }; children?: React.ReactNode }) => {
    const shader = R.isValidElement(children) ? (children.props as { source?: { sksl: string }; uniforms?: Layer['uniforms'] }) : undefined;
    const sksl = shader?.source?.sksl;
    const uniforms = shader?.uniforms;
    R.useEffect(() => {
      if (!sksl) return;
      const kind = sksl.includes('uW') ? 'hand' : sksl.includes('uLean') ? 'rest' : sksl.includes('uG0') ? 'lit' : 'live';
      const layer: Layer = { kind, planes: sksl.includes('uG0'), opacity, uniforms };
      mock.layers.add(layer);
      return () => void mock.layers.delete(layer);
    }, [sksl, opacity, uniforms]);
    return R.createElement(R.Fragment, null, children);
  };
  const Canvas = ({ children, style, testID }: { children?: React.ReactNode; style?: unknown; testID?: string }) =>
    R.createElement(View, { style, testID } as object, children);
  return new Proxy({ Skia, Rect, Canvas, PaintStyle: {}, FilterMode: {}, MipmapMode: {}, processUniforms: () => [], useCanvasRef: () => R.useRef(null) } as Record<string | symbol, unknown>, {
    get: (known, key) => (key === '__esModule' ? true : key in known ? known[key] : element),
  });
});

// On a device the UI thread's word reaches React frames later; under Jest both flush in the same act.
const REACT_LAGS_MS = 48;
jest.mock('react-native-worklets', () => {
  const actual = jest.requireActual('react-native-worklets') as Record<string, unknown>;
  return { ...actual, scheduleOnRN: (run: (...args: unknown[]) => void, ...args: unknown[]) => setTimeout(() => run(...args), REACT_LAGS_MS) };
});

const at = { x: 0, y: 0 };
const table = { rects: makeMutable({}), felt: { sx: 1, sy: 1, s: 1, kickAt: at, shakeAt: at }, motion: makeMutable(TABLE_AT_REST), pile: at, hand: at, seats: {} } as unknown as CardTable;
const sway = (lamp: ReturnType<typeof makeMutable<Lamp>>) => () =>
  lamp.modify((s) => {
    'worklet';
    stepLamp(s, 1 / 60, false);
    return s;
  }, true);
type Node = { props: { style?: unknown }; parent: Node | null };
const scaled = (node: Node | null): unknown[] =>
  node ? [...[node.props.style].flat(4).flatMap((s) => (s as { transform?: unknown[] } | undefined)?.transform ?? []), ...scaled(node.parent)] : [];
const held = (kind: Kind) => mock.images.filter((i) => i.baked && i.kind === kind && !i.texture && i.dispose.mock.calls.length === 0);
const planesHeld = () => held('weave');
const bakes = (kind: Kind) => mock.bakes.filter((b) => b.kind === kind).map((b) => b.size);
const layers = () => [...mock.layers];
const drawn = () => {
  const out = { rest: 0, hand: 0, lit: 0, live: 0 };
  for (const l of layers()) if (!l.opacity || l.opacity.value > 0) out[l.kind]++;
  return out;
};
const over = () => layers().find((l) => l.kind !== 'rest');
const crossed = () => layers().some((l) => l.kind === 'rest');
const overKind = () => (over()?.planes ? 'lit' : over() ? 'cloth' : '');
// How much of the settled felt is the lit cloth: the hand-over's own weight while it draws, none while the cross alone does.
const weight = () => {
  const hand = layers().find((l) => l.kind === 'hand' && l.opacity && l.opacity.value > 0);
  return hand ? (hand.uniforms?.value.uW ?? null) : crossed() ? 0 : null;
};
const unfreed = () => mock.images.filter((i) => i.baked && i.dispose.mock.calls.length === 0);
// The weight of the lit cloth over the settled cross on each frame the cross is mounted, as the lamp sways.
const watch = (lamp: ReturnType<typeof makeMutable<Lamp>>) => {
  const seen: (number | null)[] = [];
  const each = () => {
    sway(lamp)();
    seen.push(crossed() ? weight() : null);
  };
  return { seen, each };
};
const steps = (seen: (number | null)[]) => seen.slice(1).map((w, i) => (w === null || seen[i] === null ? 0 : Math.abs(w - (seen[i] as number))));
const flare = (lamp: ReturnType<typeof makeMutable<Lamp>>) =>
  lamp.modify((s) => {
    'worklet';
    lampControls.flare(s, false);
    return s;
  }, true);
// Past the settled felt's hand-over, when only the cross still draws.
const HANDED_OVER_MS = 600;
// The most one 16ms frame can move a `shift` ramp under withTiming's default ease, whose steepest slope is 2.
const RAMP_STEP = (2 * 16) / Motion.duration.shift;
// The cloth lit at either end of the lamp's sway, crossed by where the lamp is.
const LIT_PER_TARGET = 2;
const settle = (lamp: ReturnType<typeof makeMutable<Lamp>>, pool: readonly [number, number, number]) =>
  lamp.modify((s) => {
    'worklet';
    lampControls.setTarget(s, [pool[0], pool[1], pool[2]], false);
    return s;
  }, true);

beforeEach(() => {
  setMotionPreference('off');
  jest.useFakeTimers();
  jest.spyOn(PixelRatio, 'get').mockReturnValue(2);
  mock.bakes.length = 0;
  mock.drawing = '';
  mock.layers.clear();
  mock.images.length = 0;
  mock.centre = [20, 120, 60, 255];
  mock.blank = '';
});
afterEach(() => {
  setMotionPreference('system');
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('the felt cloth', () => {
  it('bakes its weave once, and a settled lamp lights two cloths once and only crosses them while it sways', async () => {
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={table} />);
    await frames(160, sway(lamp));
    expect(bakes('weave')).toEqual([[DESIGN.width * 2, DESIGN.height * 2]]);
    expect(planesHeld()).toHaveLength(WEAVE_PLANES);
    expect(bakes('lit')).toEqual(Array(LIT_PER_TARGET).fill([DESIGN.width * 2, DESIGN.height * 2]));
    expect(held('lit')).toHaveLength(LIT_PER_TARGET);
    expect(drawn()).toEqual({ rest: 0, hand: 1, lit: 0, live: 0 });
    await frames(1600, sway(lamp));
    expect(mock.bakes).toHaveLength(1 + LIT_PER_TARGET);
    expect(drawn()).toEqual({ rest: 1, hand: 0, lit: 0, live: 0 });
    await view.unmount();
  });

  it('hands the lit cloth over to the settled cross in a ramp, from the frame the cross is drawn', async () => {
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const { seen, each } = watch(lamp);
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={table} />);
    await frames(1000, each);
    const drawnAt = seen.findIndex((w) => w !== null);
    expect(seen[drawnAt]).toBe(1);
    expect(seen.at(-1)).toBe(0);
    expect(Math.max(...steps(seen))).toBeLessThanOrEqual(RAMP_STEP);
    expect(seen.slice(drawnAt).every((w, i, all) => w !== null && (i === 0 || w <= (all[i - 1] as number)))).toBe(true);
    await view.unmount();
  });

  it('hands the lit cloth straight over to the settled cross when the player asked for less motion', async () => {
    setMotionPreference('on');
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const { seen, each } = watch(lamp);
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={table} />);
    await frames(1000, each);
    expect(seen.filter((w) => w !== null && w > 0 && w < 1)).toEqual([]);
    expect(seen.at(-1)).toBe(0);
    await view.unmount();
  });

  it('lights a flare in full on its first frame and ramps back down over the same two cloths, lighting nothing else', async () => {
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={table} />);
    await frames(1000, sway(lamp));
    expect(weight()).toBe(0);
    const { seen, each } = watch(lamp);
    flare(lamp);
    await frames(160, each);
    expect(seen.every((w) => w === 1)).toBe(true);
    seen.length = 0;
    await frames(3200, each);
    expect(seen.at(-1)).toBe(0);
    expect(Math.max(...steps(seen))).toBeLessThan(0.05);
    expect(drawn()).toEqual({ rest: 1, hand: 0, lit: 0, live: 0 });
    expect(mock.bakes).toHaveLength(1 + LIT_PER_TARGET);
    await view.unmount();
  });

  it('draws no frame of the old cross once the lamp moves on', async () => {
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={table} />);
    await frames(1000, sway(lamp));
    const { seen, each } = watch(lamp);
    settle(lamp, [TABLE_CENTRE[0] + 200, TABLE_CENTRE[1] - 60, TABLE_CENTRE[2]]);
    await frames(160, each);
    expect(seen.filter((w) => w !== null && w < 1)).toEqual([]);
    await view.unmount();
  });

  it('lights the planes while the lamp glides, lights two cloths once it settles, and keeps those it lit before', async () => {
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={table} />);
    await frames(160, sway(lamp));
    settle(lamp, [TABLE_CENTRE[0] + 200, TABLE_CENTRE[1] - 60, TABLE_CENTRE[2]]);
    await frames(160, sway(lamp));
    expect(drawn()).toEqual({ rest: 0, hand: 0, lit: 1, live: 0 });
    await frames(6000, sway(lamp));
    expect(drawn()).toEqual({ rest: 1, hand: 0, lit: 0, live: 0 });
    expect(bakes('weave')).toHaveLength(1);
    expect(bakes('lit')).toHaveLength(2 * LIT_PER_TARGET);
    settle(lamp, TABLE_CENTRE);
    await frames(6000, sway(lamp));
    expect(drawn()).toEqual({ rest: 1, hand: 0, lit: 0, live: 0 });
    expect(bakes('lit')).toHaveLength(2 * LIT_PER_TARGET);
    await view.unmount();
  });

  it('bakes again once a new size holds still, drawing the live cloth meanwhile, and frees the old planes', async () => {
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={table} />);
    await frames(160, sway(lamp));
    const first = planesHeld();
    expect(first).toHaveLength(WEAVE_PLANES);
    await view.rerender(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1.05} sy={1.05} stops={FeltGradient} cards={table} />);
    await frames(96, sway(lamp));
    await view.rerender(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1.1} sy={1.1} stops={FeltGradient} cards={table} />);
    await frames(96, sway(lamp));
    expect(bakes('weave')).toHaveLength(1);
    expect(drawn()).toEqual({ rest: 0, hand: 0, lit: 0, live: 1 });
    await frames(400, sway(lamp));
    expect(bakes('weave')).toEqual([
      [DESIGN.width * 2, DESIGN.height * 2],
      [Math.round(DESIGN.width * 2.2), Math.round(DESIGN.height * 2.2)],
    ]);
    expect(first.every((i) => i.dispose.mock.calls.length > 0)).toBe(true);
    expect(planesHeld()).toHaveLength(WEAVE_PLANES);
    await frames(HANDED_OVER_MS, sway(lamp));
    expect(drawn()).toEqual({ rest: 1, hand: 0, lit: 0, live: 0 });
    await view.unmount();
  });

  it.each([
    [3, 1],
    [3, 1.3],
    [3.5, 1.1],
  ])('draws every pixel of the felt where it shows, at DPR %p and %p points a design point: nothing scaled, every bake on the canvas\'s own pixels', async (dpr, s) => {
    jest.spyOn(PixelRatio, 'get').mockReturnValue(dpr);
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={s} sy={s} stops={FeltGradient} cards={table} />);
    await frames(160, sway(lamp));
    const device = [Math.round(DESIGN.width * dpr * s), Math.round(DESIGN.height * dpr * s)];
    expect(bakes('weave')).toEqual([device]);
    expect(bakes('lit')).toEqual(Array(LIT_PER_TARGET).fill(device));
    const canvas = view.getByTestId('felt-skia');
    expect(canvas.props.style).toBe(StyleSheet.absoluteFill);
    expect(scaled(canvas as unknown as Node)).toEqual([]);
    await view.unmount();
  });

  it('crosses two cloths lit in one pass when a plane comes out blank, and frees the planes', async () => {
    mock.blank = 'weave';
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={table} />);
    await frames(160, sway(lamp));
    expect(bakes('weave')).toHaveLength(1);
    expect(planesHeld()).toEqual([]);
    expect(bakes('cloth')).toHaveLength(LIT_PER_TARGET);
    expect(held('cloth')).toHaveLength(LIT_PER_TARGET);
    await frames(HANDED_OVER_MS, sway(lamp));
    expect(drawn()).toEqual({ rest: 1, hand: 0, lit: 0, live: 0 });
    expect(overKind()).toBe('cloth');
    await view.unmount();
  });

  it('keeps the live cloth when every bake comes out blank, and frees what it baked', async () => {
    mock.centre = [0, 0, 0, 0];
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={table} />);
    await frames(160, sway(lamp));
    expect(mock.images.length).toBeGreaterThan(0);
    expect(drawn()).toEqual({ rest: 0, hand: 0, lit: 0, live: 1 });
    expect(unfreed()).toEqual([]);
    await view.unmount();
  });

  it('lights each lamp target once however often the lamp returns', async () => {
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={table} />);
    await frames(160, sway(lamp));
    expect(bakes('lit')).toHaveLength(LIT_PER_TARGET);
    const pools = [-200, 200, 100, -100, 0];
    expect(pools).toHaveLength(LAMP_TARGETS.length);
    for (const dx of [...pools, ...pools]) {
      settle(lamp, [TABLE_CENTRE[0] + dx, TABLE_CENTRE[1], TABLE_CENTRE[2]]);
      await frames(6000, sway(lamp));
    }
    expect(bakes('lit')).toHaveLength(LAMP_TARGETS.length * LIT_PER_TARGET);
    await view.unmount();
  });

  it("lights the next target's two cloths while the lamp glides there", async () => {
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={table} />);
    await frames(160, sway(lamp));
    const before = bakes('lit').length;
    const aim = TABLE_CENTRE[0] + 200;
    settle(lamp, [aim, TABLE_CENTRE[1] - 60, TABLE_CENTRE[2]]);
    for (let waited = 0; lamp.value.tx !== aim && waited < 200; waited++) await frames(16, sway(lamp));
    expect(lamp.value.tx).toBe(aim);
    await frames(160, sway(lamp));
    expect(bakes('lit')).toHaveLength(before + LIT_PER_TARGET);
    expect(drawn().rest).toBe(0);
    await view.unmount();
  });

  it('frees the cloths of the target it lit longest ago, and every bake when it unmounts', async () => {
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={table} />);
    await frames(160, sway(lamp));
    expect(overKind()).toBe('lit');
    const first = held('lit');
    expect(first).toHaveLength(LIT_PER_TARGET);
    for (const [i] of LAMP_TARGETS.entries()) {
      settle(lamp, [TABLE_CENTRE[0] + (i + 1) * 60 * (i % 2 ? -1 : 1), TABLE_CENTRE[1] - 60, TABLE_CENTRE[2]]);
      await frames(6000, sway(lamp));
    }
    expect(bakes('lit')).toHaveLength((LAMP_TARGETS.length + 1) * LIT_PER_TARGET);
    expect(first.every((i) => i.dispose.mock.calls.length === 1)).toBe(true);
    expect(held('lit')).toHaveLength(LAMP_TARGETS.length * LIT_PER_TARGET);
    expect(unfreed().length).toBeGreaterThan(0);
    await view.unmount();
    await frames(64);
    expect(unfreed()).toEqual([]);
  });

  it('holds no texture of a disposed surface as a plane or a lit cloth', async () => {
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={table} />);
    await frames(160, sway(lamp));
    const kept = mock.images.filter((i) => i.baked && i.dispose.mock.calls.length === 0);
    expect(kept).toHaveLength(WEAVE_PLANES + LIT_PER_TARGET);
    expect(kept.filter((i) => i.dead)).toEqual([]);
    expect(kept.filter((i) => i.texture)).toEqual([]);
    await view.unmount();
  });

  it('keeps its bakes when the build cannot read pixels back', async () => {
    mock.centre = null;
    const lamp = makeMutable(restingLamp(TABLE_CENTRE));
    const view = await render(<FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={1} sy={1} stops={FeltGradient} cards={table} />);
    await frames(160, sway(lamp));
    await frames(HANDED_OVER_MS, sway(lamp));
    expect(drawn()).toEqual({ rest: 1, hand: 0, lit: 0, live: 0 });
    await view.unmount();
  });
});
