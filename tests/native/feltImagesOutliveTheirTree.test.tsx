// tests/native/feltImagesOutliveTheirTree.test.tsx — Skia commits a canvas's children in a React root of its own, later than the
// page: an image the felt has dropped is freed once Skia no longer draws it, however late that is, and is freed then.
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React from 'react';
import { act, render } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';

import { TABLE_AT_REST } from '@/components/table/cardRects';
import { FeltCanvas } from '@/components/table/feltCanvas';
import { WEAVE_PLANES } from '@/components/table/feltShader';
import { TABLE_CENTRE, restingLamp, stepLamp, steppedLamp } from '@/components/table/lampRig';
import type { CardTable } from '@/components/table/useCardRects';
import { setMotionPreference } from '@/lib/accessibility';
import { FeltGradient } from '@/lib/tokens';
import { frames } from './helpers/exchangeLegs';

type Baked = { freed: number };
/** `late` holds Skia's commit back; `drawn` is what its last commit draws. */
const mock = { late: false, commit: () => {}, made: [] as Baked[], drawn: new Map<Baked, number>(), freedWhileDrawn: 0 };

jest.mock('@shopify/react-native-skia', () => {
  const R = require('react') as typeof import('react');
  const call: object = new Proxy(function () {}, { get: (_, key) => (key === 'then' ? undefined : call), apply: () => call });
  const element = ({ children }: { children?: React.ReactNode }) => R.createElement(R.Fragment, null, children);
  const bakedImage = () => {
    const image = {
      freed: 0,
      dispose: () => {
        image.freed += 1;
        if (mock.drawn.get(image)) mock.freedWhileDrawn += 1;
      },
      makeShaderOptions: () => call,
      width: () => 874,
      height: () => 402,
      readPixels: () => new Uint8Array([20, 120, 60, 255]),
    };
    mock.made.push(image);
    return image;
  };
  const surface = () => ({ getCanvas: () => call, flush: () => {}, dispose: () => {}, makeImageSnapshot: () => ({ dispose: () => {}, makeNonTextureImage: bakedImage }) });
  const Drawn = ({ image }: { image: Baked }) => {
    R.useLayoutEffect(() => {
      mock.drawn.set(image, (mock.drawn.get(image) ?? 0) + 1);
      return () => void mock.drawn.set(image, mock.drawn.get(image)! - 1);
    }, [image]);
    return null;
  };
  const Canvas = ({ children }: { children?: React.ReactNode }) => {
    const [committed, setCommitted] = R.useState(children);
    const latest = R.useRef(children);
    R.useLayoutEffect(() => {
      latest.current = children;
      mock.commit = () => setCommitted(latest.current);
      if (!mock.late) setCommitted(children);
    }, [children]);
    return R.createElement(R.Fragment, null, committed);
  };
  const Skia = new Proxy(call, { get: (_, key) => (key === 'Surface' ? { Make: surface, MakeOffscreen: surface } : call) });
  return new Proxy({ Skia, Canvas, Image: Drawn, ImageShader: Drawn, PaintStyle: {}, FilterMode: {}, MipmapMode: {}, processUniforms: () => [], useCanvasRef: () => R.useRef(null) } as Record<string | symbol, unknown>, {
    get: (known, key) => (key === '__esModule' ? true : key in known ? known[key] : element),
  });
});

const at = { x: 0, y: 0 };
const table = { rects: makeMutable({}), felt: { sx: 1, sy: 1, s: 1, kickAt: at, shakeAt: at }, motion: makeMutable(TABLE_AT_REST), pile: at, hand: at, seats: {} } as unknown as CardTable;
const lamp = makeMutable(restingLamp(TABLE_CENTRE));
const felt = (sx: number) => <FeltCanvas lamp={lamp} now={steppedLamp(lamp).now} sx={sx} sy={sx} stops={FeltGradient} cards={table} />;
const sway = () =>
  lamp.modify((s) => {
    'worklet';
    stepLamp(s, 1 / 60, false);
    return s;
  }, true);
const drawnNow = () => [...mock.drawn].filter(([, n]) => n > 0).map(([image]) => image);
const RAIL_AND_REST = 1 + WEAVE_PLANES + 2;

beforeEach(() => {
  setMotionPreference('off');
  jest.useFakeTimers();
  Object.assign(mock, { late: false, made: [], drawn: new Map(), freedWhileDrawn: 0 });
});
afterEach(() => {
  setMotionPreference('system');
  jest.useRealTimers();
});

describe('an image the felt has baked', () => {
  it('outlives every resize until Skia draws the new one, and is freed once then', async () => {
    const view = await render(felt(1));
    await frames(320, sway);
    const first = drawnNow();
    expect(first).toHaveLength(RAIL_AND_REST);

    mock.late = true;
    await view.rerender(felt(1.1));
    await frames(1000, sway);
    await view.rerender(felt(1.2));
    await frames(1000, sway);
    expect(drawnNow()).toEqual(first);
    expect(first.map((image) => image.freed)).toEqual(first.map(() => 0));

    await act(async () => mock.commit());
    await frames(64);
    const now = drawnNow();
    expect(now).toHaveLength(RAIL_AND_REST);
    expect(mock.made.filter((image) => image.freed !== (now.includes(image) ? 0 : 1))).toEqual([]);
    expect(mock.freedWhileDrawn).toBe(0);
    await view.unmount();
  });

  it('is freed when the felt unmounts before Skia has drawn what replaced it', async () => {
    const view = await render(felt(1));
    await frames(320, sway);
    mock.late = true;
    await view.rerender(felt(1.1));
    await frames(1000, sway);
    await view.unmount();
    await frames(64);
    expect(mock.made.length).toBeGreaterThan(RAIL_AND_REST);
    expect(mock.made.filter((image) => image.freed !== 1)).toEqual([]);
  });
});
