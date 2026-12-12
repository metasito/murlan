// tests/native/webRestPause.test.tsx — on web the resting table's CSS ambience (the motes, the moth, the fans' gloss and
// the felt's end B) stops after REST_PAUSE_S untouched, as native's lamp and motes do, and the same events start it again.
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React, { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { useSharedValue } from 'react-native-reanimated';
import { REST_PAUSE_S, TABLE_CENTRE, type Pool } from '@/components/table/lampRig';
import { MoteLayer } from '@/components/table/moteLayer';
import { NO_LANDING } from '@/components/table/useFlightClock';
import { offTickMs } from '@/components/table/moteTracks';
import { AMBIENT_HZ, frameIntervalMs } from '@/lib/motion';
import { LAMP_SETTLE_MS, useLampRig, type LampRig } from '@/components/table/useLampRig';
import { mulberry32 } from '@/lib/game/simulate';
import { FRAME_MS } from './helpers/frames';
import { setMotion } from './harness/env';

const g = globalThis as Record<string, unknown>;
const savedDocument = g.document;
const frames = (n: number) => act(async () => void jest.advanceTimersByTime(n * FRAME_MS));
const SECOND = Math.round(1000 / FRAME_MS);

const held: { rig?: LampRig } = {};
/** `endB` false is the fallback felt, or an end B given up: the rig steps the sway itself and never holds. */
function Table({ pool = TABLE_CENTRE, endB = true }: { pool?: Pool; endB?: boolean } = {}) {
  const rig = useLampRig({ pool, deal: undefined, width: 874, height: 402, landing: useSharedValue(NO_LANDING) });
  useEffect(() => {
    held.rig = rig;
    // The felt's end B shows a rested lamp's end: what lets the web rig hold (`endsCarry`).
    if (endB) rig.tracks!.ends.set(1);
  }, [rig, endB]);
  return <MoteLayer rig={rig} />;
}
const rig = () => held.rig!;

type Node = { props?: Record<string, unknown>; children?: (Node | string)[] | null };
function moteNodes(n: Node | Node[] | string | null, into: Node[] = []): Node[] {
  if (!n || typeof n === 'string') return into;
  if (Array.isArray(n)) {
    n.forEach((c) => moteNodes(c, into));
    return into;
  }
  if (n.props?.testID === 'air-mote') into.push(n);
  (n.children ?? []).forEach((c) => moteNodes(c as Node, into));
  return into;
}
// The motes stand, play and move by steering their animations, as the page's CSS animations are steered. A mote never steered runs, and so
// does one rendered since its steer: new keyframes start a new animation, which the steer never reached.
const mockPaused = new Map<unknown, { paused: boolean; style: unknown }>();
const mockStyleOf = (node: unknown) => (node as { props?: { style?: unknown } }).props?.style;
const mockPlaces = new Map<unknown, number>();
jest.mock('@/lib/motion', () => ({
  ...jest.requireActual<object>('@/lib/motion'),
  steerAmbient: (node: unknown, to: { paused?: boolean; place?: number }) => {
    if (to.paused !== undefined) mockPaused.set(node, { paused: to.paused, style: mockStyleOf(node) });
    if (to.place !== undefined) mockPlaces.set(node, to.place);
  },
}));
const built = (view: Awaited<ReturnType<typeof render>>) => moteNodes(view.toJSON() as Node | Node[] | null);
const motes = (view: Awaited<ReturnType<typeof render>>) => {
  const count = built(view).length;
  expect(mockPaused.size).toBeLessThanOrEqual(count);
  const steered = [...mockPaused].map(([node, at]) => (at.paused && at.style === mockStyleOf(node) ? 'paused' : 'running'));
  return [...steered, ...Array<string>(count - steered.length).fill('running')];
};
/** What each mote was rendered with: Reanimated's jest renderer keeps the CSS animation props in `jestInlineStyle`, a new object on every render of the mote. */
const renderedStyles = (view: Awaited<ReturnType<typeof render>>) => built(view).map((n) => n.props!.jestInlineStyle);

/** Renders and lets the motes build (a timer, a commit, a timer): one `advanceTimersByTime` call commits nothing between its timers. */
const mount = async (ui: React.ReactElement) => {
  const view = await render(ui);
  await frames(3);
  return view;
};

const restUntouched = async (ui: React.ReactElement) => {
  const view = await mount(ui);
  await frames((REST_PAUSE_S + 2) * SECOND);
  return view;
};

beforeEach(() => {
  mockPaused.clear();
  mockPlaces.clear();
  jest.replaceProperty(Platform, 'OS', 'web');
  g.document = { hidden: false, addEventListener: () => {}, removeEventListener: () => {} };
  jest.useFakeTimers();
  jest.spyOn(Math, 'random').mockImplementation(mulberry32(7));
});
afterEach(() => {
  mockPaused.clear();
  mockPlaces.clear();
  g.document = savedDocument;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('the web table at rest', () => {
  it('plays its ambience before REST_PAUSE_S untouched, and stops it all after', async () => {
    await setMotion('off');
    const view = await mount(<Table />);
    await frames((REST_PAUSE_S - 2) * SECOND);
    expect(rig().paused.value).toBe(false);
    expect(rig().tracks!.halted()).toBe(false);
    const playing = motes(view);
    expect(playing.length).toBeGreaterThan(0);
    expect(playing.every((s) => s === 'running')).toBe(true);

    await frames(4 * SECOND);
    expect(rig().paused.value).toBe(true);
    expect(rig().tracks!.halted()).toBe(true);
    const still = motes(view);
    expect(still.length).toBe(playing.length);
    expect(still.every((s) => s === 'paused')).toBe(true);
    await view.unmount();
  });

  it('stops the held clock the tracks are steered by while paused, so they resume where they stood', async () => {
    await setMotion('off');
    const view = await restUntouched(<Table />);
    const at = rig().clock();
    await frames(5 * SECOND);
    expect(rig().clock()).toBe(at);
    await act(async () => rig().touch());
    await frames(SECOND);
    expect(rig().clock()).toBeGreaterThan(at);
    await view.unmount();
  });

  describe('once paused, plays again on', () => {
    const playsAgain = async (view: Awaited<ReturnType<typeof render>>) => {
      await frames(SECOND);
      expect(rig().paused.value).toBe(false);
      expect(rig().tracks!.halted()).toBe(false);
      expect(motes(view).every((s) => s === 'running')).toBe(true);
    };

    it('a touch on the table', async () => {
      await setMotion('off');
      const view = await restUntouched(<Table />);
      await act(async () => rig().touch());
      await playsAgain(view);
      await view.unmount();
    });

    it('a turn to another seat', async () => {
      await setMotion('off');
      const view = await restUntouched(<Table />);
      await view.rerender(<Table pool={[300, 200, 400]} />);
      await playsAgain(view);
      await view.unmount();
    });

    it('a hold on the lamp level', async () => {
      await setMotion('off');
      const view = await restUntouched(<Table />);
      await act(async () => rig().hold('link', 0.5, 4));
      await playsAgain(view);
      await view.unmount();
    });

    it('a return to the foreground', async () => {
      await setMotion('off');
      const subs: ((s: string) => void)[] = [];
      jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, handler: (s: string) => void) => {
        subs.push(handler);
        return { remove: () => {} };
      }) as never);
      const view = await restUntouched(<Table />);
      expect(rig().paused.value).toBe(true);
      await act(async () => subs.forEach((h) => h('active')));
      await playsAgain(view);
      await view.unmount();
    });
  });

  it('pauses the same where no end B lets the rig hold, and stops stepping it', async () => {
    await setMotion('off');
    const view = await restUntouched(<Table endB={false} />);
    expect(rig().paused.value).toBe(true);
    expect(rig().tracks!.halted()).toBe(true);
    expect(motes(view).every((s) => s === 'paused')).toBe(true);
    const t = rig().lamp.value.t;
    await frames(2 * SECOND);
    expect(rig().lamp.value.t).toBe(t);
    await act(async () => rig().touch());
    await frames(SECOND);
    expect(rig().tracks!.halted()).toBe(false);
    expect(rig().lamp.value.t).toBeGreaterThan(t);
    await view.unmount();
  });

  it('a touch before the deadline puts the pause off by a whole REST_PAUSE_S', async () => {
    await setMotion('off');
    const view = await mount(<Table />);
    await frames((REST_PAUSE_S - 5) * SECOND);
    await act(async () => rig().touch());
    await frames(10 * SECOND);
    expect(rig().paused.value).toBe(false);
    await frames((REST_PAUSE_S - 5) * SECOND);
    expect(rig().paused.value).toBe(true);
    await view.unmount();
  });

  describe('a frozen lamp', () => {
    const freeze = async (amount: number) => {
      await act(async () => rig().freeze(amount));
      await frames(SECOND);
      await frames(3);
    };

    it('stands the motes, and a thaw under the same light moves them where the air is without rendering them again', async () => {
      await setMotion('off');
      const view = await mount(<Table />);
      await frames(2 * SECOND);
      const before = renderedStyles(view);
      expect(before.length).toBeGreaterThan(0);
      await freeze(1);
      expect(motes(view).every((s) => s === 'paused')).toBe(true);
      mockPlaces.clear();
      await freeze(0);
      expect(motes(view).every((s) => s === 'running')).toBe(true);
      const after = renderedStyles(view);
      expect(after.length).toBe(before.length);
      after.forEach((style, k) => expect(style).toBe(before[k]));
      expect(mockPlaces.size).toBe(before.length);
      // Steered to the active time of a loop place: on the air's 1/AMBIENT_HZ grid once the steps' half-frame lead is taken off.
      const lead = offTickMs(frameIntervalMs()) / 1000;
      for (const place of mockPlaces.values()) {
        const steps = (place - lead) * AMBIENT_HZ;
        expect(steps).toBeGreaterThanOrEqual(0);
        expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-6);
      }
      await view.unmount();
    });

    it('keeps standing the motes a new light builds after it froze', async () => {
      await setMotion('off');
      const view = await mount(<Table />);
      await frames(2 * SECOND);
      const before = renderedStyles(view);
      await view.rerender(<Table pool={[300, 200, 400]} />);
      await act(async () => rig().freeze(1));
      await frames(Math.ceil(LAMP_SETTLE_MS / FRAME_MS) + 8 * SECOND);
      await frames(3);
      const after = renderedStyles(view);
      // The new light rendered the motes.
      expect(after.some((style, k) => style !== before[k])).toBe(true);
      expect(motes(view).every((s) => s === 'paused')).toBe(true);
      await view.unmount();
    });
  });

  describe('the page', () => {
    const listeners = new Set<() => void>();
    const page = async (hidden: boolean) => {
      (g.document as { hidden: boolean }).hidden = hidden;
      await act(async () => listeners.forEach((l) => l()));
    };
    beforeEach(() => {
      listeners.clear();
      g.document = {
        hidden: false,
        addEventListener: (_: string, l: () => void) => listeners.add(l),
        removeEventListener: (_: string, l: () => void) => listeners.delete(l),
      };
    });

    it('stands the ambience while hidden and plays it on return, with no touch to wait for', async () => {
      await setMotion('off');
      const view = await mount(<Table />);
      await frames(2 * SECOND);
      await page(true);
      expect(rig().tracks!.halted()).toBe(true);
      expect(rig().paused.value).toBe(false);
      await page(false);
      expect(rig().tracks!.halted()).toBe(false);
      await view.unmount();
    });

    it('keeps standing the motes a new light builds while it is hidden', async () => {
      await setMotion('off');
      const view = await mount(<Table />);
      await frames(2 * SECOND);
      const before = renderedStyles(view);
      await page(true);
      await frames(3);
      await view.rerender(<Table pool={[300, 200, 400]} />);
      await frames(Math.ceil(LAMP_SETTLE_MS / FRAME_MS) + 8 * SECOND);
      await frames(3);
      expect(rig().tracks!.halted()).toBe(true);
      // The new light rendered the motes.
      expect(renderedStyles(view).some((style, k) => style !== before[k])).toBe(true);
      expect(motes(view).every((s) => s === 'paused')).toBe(true);
      await view.unmount();
    });

    it('leaves no listener behind on unmount', async () => {
      await setMotion('off');
      const view = await mount(<Table />);
      await frames(2 * SECOND);
      expect(listeners.size).toBeGreaterThan(0);
      await view.unmount();
      expect(listeners.size).toBe(0);
    });

    it('plays again when reduced motion is switched while paused', async () => {
      await setMotion('off');
      const view = await restUntouched(<Table />);
      expect(rig().paused.value).toBe(true);
      await setMotion('on');
      await frames(SECOND);
      expect(rig().paused.value).toBe(false);
      expect(rig().tracks!.halted()).toBe(false);
      await view.unmount();
    });
  });
});
