// tests/native/webRestPause.test.tsx — on web the resting table's CSS ambience (the motes, the moth, the fans' gloss and
// the felt's end B) stops after REST_PAUSE_S untouched, as native's lamp and motes do, and the same events start it again.
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React, { useEffect } from 'react';
import { StyleSheet, AppState, Platform } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { useSharedValue } from 'react-native-reanimated';
import { REST_PAUSE_S, TABLE_CENTRE, type Pool } from '@/components/table/lampRig';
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
function playStates(n: Node | Node[] | string | null, into: string[] = []): string[] {
  if (!n || typeof n === 'string') return into;
  if (Array.isArray(n)) {
    n.forEach((c) => playStates(c, into));
    return into;
  }
  if (n.props?.testID === 'air-mote') {
    // Reanimated's jest renderer keeps the CSS animation props out of `style`.
    const state = (StyleSheet.flatten(n.props.jestInlineStyle as never) as { animationPlayState?: string } | undefined)?.animationPlayState;
    if (state) into.push(state);
  }
  (n.children ?? []).forEach((c) => playStates(c as Node, into));
  return into;
}
// The motes stand and play by steering their animations, as the page's CSS animations are mockSteered; a steer outranks the style they were built with.
const mockSteered = new Map<unknown, boolean>();
jest.mock('@/lib/motion', () => ({
  ...jest.requireActual<object>('@/lib/motion'),
  steerAmbient: (node: unknown, to: { paused?: boolean }) => {
    if (to.paused !== undefined) mockSteered.set(node, to.paused);
  },
}));
const motes = (view: Awaited<ReturnType<typeof render>>) => {
  const built = playStates(view.toJSON() as Node | Node[] | null);
  if (mockSteered.size === 0) return built;
  expect(mockSteered.size).toBe(built.length);
  return [...mockSteered.values()].map((paused) => (paused ? 'paused' : 'running'));
};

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
  mockSteered.clear();
  jest.replaceProperty(Platform, 'OS', 'web');
  g.document = { hidden: false, addEventListener: () => {}, removeEventListener: () => {} };
  jest.useFakeTimers();
  jest.spyOn(Math, 'random').mockImplementation(mulberry32(7));
});
afterEach(() => {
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

  it('stops the held clock the tracks are mockSteered by while paused, so they resume where they stood', async () => {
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
