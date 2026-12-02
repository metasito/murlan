// tests/native/mothTakeOff.test.tsx — the moth's clock and its view start together, at the commit of its flight.
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { useSharedValue } from 'react-native-reanimated';

const mockSources = new Map<string, () => unknown>();
jest.mock('@/lib/e2eTrace', () => ({
  useTraceSource: (field: string, read: (() => unknown) | null) => void (read ? mockSources.set(field, read) : mockSources.delete(field)),
  traceOnset: () => {},
}));

import { TABLE_CENTRE } from '@/components/table/lampRig';
import { MoteLayer } from '@/components/table/moteLayer';
import { NO_LANDING } from '@/components/table/useFlightClock';
import { useLampRig, type LampRig } from '@/components/table/useLampRig';
import { mulberry32 } from '@/lib/game/simulate';
import { FRAME_MS } from './helpers/frames';
import { setMotion } from './harness/env';

const g = globalThis as Record<string, unknown>;
const savedDocument = g.document;
const frames = (n: number) => act(async () => void jest.advanceTimersByTime(n * FRAME_MS));
/** Half a second between a timer and its commit. */
const LATE = 30;
const SECOND = Math.round(1000 / FRAME_MS);

const held: { rig?: LampRig } = {};
function Table() {
  const rig = useLampRig({ pool: TABLE_CENTRE, deal: undefined, width: 874, height: 402, landing: useSharedValue(NO_LANDING) });
  useEffect(() => {
    held.rig = rig;
    rig.tracks!.ends.set(1);
  }, [rig]);
  return <MoteLayer rig={rig as LampRig} />;
}

type Point = { x: number; y: number };

beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'web');
  g.document = { hidden: false, addEventListener: () => {}, removeEventListener: () => {} };
  jest.useFakeTimers();
  jest.spyOn(Math, 'random').mockImplementation(mulberry32(7));
  mockSources.clear();
});
afterEach(() => {
  g.document = savedDocument;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('the moth at rest', () => {
  it('starts its clock when its flight commits, however long after the timer that asked for it', async () => {
    await setMotion('off');
    const view = await render(<Table />);
    await frames(3);
    const at = () => mockSources.get('moth')?.() as Point | null | undefined;
    // Nothing commits between the timers of one `frames` call, so the timer fires inside it and the commit waits for its end.
    for (let n = 0; n < 40 && !at(); n++) await frames(LATE);
    // `mothPose`'s height has no sway in it: 32 pt above the light at the start of the crossing.
    expect(at()!.y - (mockSources.get('lamp')!() as Point).y).toBeCloseTo(-32, 1);
    await view.unmount();
  });

  it('leaves after a pause in its flight, with no other flight to replace it', async () => {
    await setMotion('off');
    const view = await render(<Table />);
    await frames(3);
    const nodes = () => JSON.stringify(view.toJSON()).length;
    const still = nodes();
    const moth = () => mockSources.get('moth')?.();
    for (let n = 0; n < 40 && !moth(); n++) await frames(LATE);
    const flying = nodes();
    expect(flying).toBeGreaterThan(still);
    await act(async () => held.rig!.freeze(1));
    await frames(SECOND);
    await act(async () => held.rig!.freeze(0));
    for (let n = 0; n < 6; n++) await frames(SECOND);
    expect(nodes()).toBeLessThan(flying);
    await view.unmount();
  });
});
