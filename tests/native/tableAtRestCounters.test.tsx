// tests/native/tableAtRestCounters.test.tsx — what a table with motion on costs the UI thread at rest under the baked
// studio light (look A): counted in frame-callback runs, not registrations. The lamp holds still and the air draws no
// motes, so nothing runs at rest; an event still runs its callback and releases it, so a dead table cannot pass.
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React, { useEffect } from 'react';
import { act, render } from '@testing-library/react-native';
import type { FrameInfo } from 'react-native-reanimated';

const mockRuns: number[] = [];
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual<typeof import('react-native-reanimated')>('react-native-reanimated');
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    __esModule: true,
    useFrameCallback: (cb: (frame: FrameInfo) => void, auto?: boolean) => {
      const [slot] = React.useState(() => mockRuns.push(0) - 1);
      return actual.useFrameCallback((frame: FrameInfo) => {
        mockRuns[slot]++;
        cb(frame);
      }, auto);
    },
  };
});
jest.mock('@shopify/react-native-skia', () => {
  const React = require('react') as typeof import('react');
  const call: object = new Proxy(function () {}, { get: (_, key) => (key === 'then' ? undefined : call), apply: () => call });
  const element = ({ children }: { children?: React.ReactNode }) => React.createElement(React.Fragment, null, children);
  return new Proxy({ Skia: call, PaintStyle: {}, rect: () => call } as Record<string | symbol, unknown>, {
    get: (known, key) => (key === '__esModule' ? true : key in known ? known[key] : element),
  });
});

import { useSharedValue } from 'react-native-reanimated';
import { TABLE_CENTRE } from '@/components/table/lampRig';
import { ParticleLayer } from '@/components/table/particleLayer';
import { NO_LANDING } from '@/components/table/useFlightClock';
import { useLampRig, type LampRig } from '@/components/table/useLampRig';
import type { ParticleEmitter, ParticleSpawn } from '@/components/table/particles';
import { mulberry32 } from '@/lib/game/simulate';
import { FRAME_MS } from './helpers/frames';
import { setMotion } from './harness/env';

const frames = (n: number) => act(async () => void jest.advanceTimersByTime(n * FRAME_MS));
const total = () => mockRuns.reduce((a, b) => a + b, 0);
const SECOND = Math.round(1000 / FRAME_MS);
const DUST: ParticleSpawn = { x: 0, y: 0, vx: 0, vy: 0, g: 0, drag: 1, life: 1, size: 1, col: '#ffffff', shape: 'dot', glow: 0 };

const held: { rig?: LampRig; live?: () => number } = {};
function Table({ emitter, dim = false }: { emitter?: React.Ref<ParticleEmitter>; dim?: boolean }) {
  const landing = useSharedValue(NO_LANDING);
  const rig = useLampRig({ pool: TABLE_CENTRE, deal: undefined, width: 874, height: 402, landing, dim });
  useEffect(() => {
    held.rig = rig;
  }, [rig]);
  return <ParticleLayer ref={emitter} rig={rig} landing={landing} />;
}
const rigNow = () => held.rig!;

/** Callback runs a second over `seconds`, and how many lights the felt drew. */
async function window(seconds: number) {
  const all = total();
  const drawn = new Set<number>();
  for (let i = 0; i < seconds * SECOND; i++) {
    await frames(1);
    drawn.add(rigNow().lamp.value.drawn.lx);
  }
  return { runs: (total() - all) / seconds, lights: drawn.size };
}

beforeEach(() => {
  mockRuns.length = 0;
  jest.useFakeTimers();
  jest.spyOn(Math, 'random').mockImplementation(mulberry32(7));
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('a table at rest under the baked studio light, motion on', () => {
  it('runs no frame callback and holds the light still', async () => {
    await setMotion('off');
    const view = await render(<Table />);
    await frames(SECOND);
    const w = await window(3);
    expect(w.runs).toBe(0);
    expect(w.lights).toBe(1);
    await view.unmount();
  });

  it('runs the particles for an emit and releases them once it has faded', async () => {
    await setMotion('off');
    const emitter = React.createRef<ParticleEmitter>();
    const view = await render(<Table emitter={emitter} />);
    await frames(SECOND);
    await act(async () => emitter.current!.emit([DUST]));
    expect((await window(1)).runs).toBeGreaterThan(0);
    await frames(5 * SECOND);
    expect((await window(2)).runs).toBe(0);
    await view.unmount();
  });

  it('runs the lamp while it dims and releases it at the new level', async () => {
    await setMotion('off');
    const view = await render(<Table />);
    await frames(SECOND);
    await view.rerender(<Table dim />);
    expect((await window(1)).runs).toBeGreaterThan(0);
    await frames(20 * SECOND);
    expect((await window(2)).runs).toBe(0);
    await view.unmount();
  });
});
