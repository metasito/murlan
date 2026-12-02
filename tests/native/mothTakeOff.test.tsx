// tests/native/mothTakeOff.test.tsx — the moth is on the table before it sets off, so the first frame that shows it is its
// take-off: a flight committed at take-off is shown a commit late, its path frames ahead of the mockup's (rest-air parity).
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React, { useEffect } from 'react';
import { StyleSheet, Platform } from 'react-native';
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
const SECOND = Math.round(1000 / FRAME_MS);

function Table() {
  const rig = useLampRig({ pool: TABLE_CENTRE, deal: undefined, width: 874, height: 402, landing: useSharedValue(NO_LANDING) });
  useEffect(() => void rig.tracks!.ends.set(1), [rig]);
  return <MoteLayer rig={rig as LampRig} />;
}

type Node = { props?: Record<string, unknown>; children?: (Node | string)[] | null };
/** The moth's animation delay in ms, or undefined while no moth view is mounted. */
function mothDelay(n: Node | Node[] | string | null): number | undefined {
  if (!n || typeof n === 'string') return undefined;
  if (Array.isArray(n)) return n.map(mothDelay).find((d) => d !== undefined);
  if (n.props?.testID === 'air-moth') {
    const style = StyleSheet.flatten(n.props.jestInlineStyle as never) as { animationDelay?: string } | undefined;
    return parseFloat(style?.animationDelay ?? 'NaN');
  }
  return (n.children ?? []).map((c) => mothDelay(c as Node)).find((d) => d !== undefined);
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
  it('is mounted, waiting, before it sets off, and its first traced frame is the start of its crossing', async () => {
    await setMotion('off');
    const view = await render(<Table />);
    await frames(3);
    let first: { moth: Point; lamp: Point; waiting: number | undefined } | null = null;
    for (let n = 0; n < 20 * SECOND && !first; n++) {
      const waiting = mothDelay(view.toJSON() as Node | Node[] | null);
      await frames(1);
      const moth = mockSources.get('moth')?.() as Point | null | undefined;
      if (moth) first = { moth, lamp: mockSources.get('lamp')!() as Point, waiting };
    }
    expect(first).not.toBeNull();
    expect(first!.waiting).toBeGreaterThan(0);
    // `mothPose` at q = 0 is 130 pt left of the light and 32 above it; a frame of the crossing moves it under 3 pt.
    expect(Math.hypot(first!.moth.x - first!.lamp.x + 130, first!.moth.y - first!.lamp.y + 32)).toBeLessThan(3.5);
    await view.unmount();
  });
});
