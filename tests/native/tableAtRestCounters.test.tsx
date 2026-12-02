// tests/native/tableAtRestCounters.test.tsx — what a resting table with motion costs the UI thread, counted in frame
// callback runs, not registrations: the lamp runs once per light the felt draws, not once a frame, and after REST_PAUSE_S
// untouched the lamp and the motes stop until the next touch.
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
import { REST_PAUSE_S, TABLE_CENTRE } from '@/components/table/lampRig';
import { ParticleLayer } from '@/components/table/particleLayer';
import { NO_LANDING } from '@/components/table/useFlightClock';
import { useLampRig, type LampRig } from '@/components/table/useLampRig';
import { mulberry32 } from '@/lib/game/simulate';
import { FRAME_MS } from './helpers/frames';
import { setMotion } from './harness/env';

const frames = (n: number) => act(async () => void jest.advanceTimersByTime(n * FRAME_MS));
const total = () => mockRuns.reduce((a, b) => a + b, 0);
const SECOND = Math.round(1000 / FRAME_MS);

const held: { rig?: LampRig } = {};
function Table() {
  const landing = useSharedValue(NO_LANDING);
  const rig = useLampRig({ pool: TABLE_CENTRE, deal: undefined, width: 874, height: 402, landing });
  useEffect(() => {
    held.rig = rig;
  }, [rig]);
  return <ParticleLayer rig={rig} landing={landing} />;
}
const rigNow = () => held.rig!;

/** Callback runs a second of the lamp (slot 0), the motes (slot 1) and all, and the lights the felt drew, sampled every frame, over `seconds`. */
async function window(seconds: number) {
  const runs = mockRuns[0];
  const moteRuns = mockRuns[1];
  const all = total();
  const drawn = new Set<number>();
  for (let i = 0; i < seconds * SECOND; i++) {
    await frames(1);
    drawn.add(rigNow().lamp.value.drawn.lx);
  }
  return { lampRuns: (mockRuns[0] - runs) / seconds, moteRuns: (mockRuns[1] - moteRuns) / seconds, allRuns: (total() - all) / seconds, lights: drawn.size };
}

// The moth steps every frame while it flies: a seed fixes when it does, so the windows count the same frames each run.
beforeEach(() => {
  mockRuns.length = 0;
  jest.useFakeTimers();
  jest.spyOn(Math, 'random').mockImplementation(mulberry32(7));
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('a resting table with motion', () => {
  it('steps the lamp only when its sway crosses a felt step, and the light still sways', async () => {
    await setMotion('off');
    const view = await render(<Table />);
    await frames(SECOND);
    const w = await window(4);
    expect(w.lampRuns * 4).toBeLessThanOrEqual(w.lights + 2);
    expect(w.lights).toBeGreaterThanOrEqual(8);
    await view.unmount();
  });

  it('runs the motes once per 30 Hz step, not once a frame, while only the motes drift', async () => {
    await setMotion('off');
    const view = await render(<Table />);
    await frames(SECOND);
    const w = await window(4);
    expect(w.moteRuns).toBeLessThanOrEqual(31);
    expect(w.moteRuns).toBeGreaterThanOrEqual(25);
    await view.unmount();
  });

  it('stops the lamp and the motes after REST_PAUSE_S untouched, and a touch starts them again', async () => {
    await setMotion('off');
    const view = await render(<Table />);
    await frames((REST_PAUSE_S + 1) * SECOND);
    const paused = await window(2);
    expect(paused.allRuns).toBe(0);
    expect(paused.lights).toBe(1);
    await act(async () => rigNow().touch());
    const woken = await window(2);
    expect(woken.allRuns).toBeGreaterThan(0);
    expect(woken.lights).toBeGreaterThanOrEqual(3);
    await view.unmount();
  });
});
