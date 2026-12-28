// tests/native/showClock.test.tsx — the one clock of a play's light: the lamps sink under a bomb's fall, are given back whole, and are nobody's in between.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { makeMutable } from 'react-native-reanimated';
import type { FlyDirection } from '@/components/seatLayout';
import { useLamps } from '@/components/table/lamps';
import { OVER, SHOWS, standingOf, type Cue } from '@/components/table/playShow';
import { fallsOn, stopsFalling, useShowClock, type Falling } from '@/components/table/showClock';
import { NO_LANDING } from '@/components/table/useFlightClock';
import { setReduceFlashes } from '@/lib/accessibility';
import { setMotion } from './harness/env';
import { fireLanding } from './helpers/landing';

async function table() {
  const landing = makeMutable(NO_LANDING);
  const { result, unmount } = await renderHook(() => {
    const lamps = useLamps('right');
    return { lamps, ...useShowClock(landing, lamps, 'right') };
  });
  const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
  const lit = () => {
    const { lamps, dark, pile, cloth: over } = result.current;
    return [lamps.dip, lamps.swell, dark, pile, over, ...Object.values(lamps.own)].map((v) => v.get());
  };
  await pass(400);
  const falls = (ms: number) => act(async () => result.current.falling.set({ key: 'thrown', rollMs: 0, force: 'bomb', height: 0, by: 'top', lies: { x: 400, y: 170, span: 150 }, ms }));
  const cloth = () => result.current.cloth.get();
  const cue = (of: Cue) => act(async () => result.current.cue(of, 'left'));
  return { landing, pass, lit, cloth, falls, cue, unmount };
}
const REST = [0, 0, 0, 0, 0, 0, 0, 0, 0];

describe("a play's light", () => {
  beforeEach(() => void jest.useFakeTimers());
  afterEach(async () => {
    jest.useRealTimers();
    await setMotion('off');
  });

  it('is dark before a bomb touches, bright on its contact, and leaves every lamp as it found it', async () => {
    const { landing, pass, lit, falls, unmount } = await table();
    await falls(-60);
    expect(lit().slice(0, 2)).toEqual([1, 0]);
    expect(lit()[2]).toBeGreaterThan(0.2);
    await act(async () => fireLanding(landing, { cards: 4, tier: 'bomb' }));
    await pass(48);
    expect(lit()[1]).toBeGreaterThan(0.6);
    await pass(SHOWS.bomb[0].endMs + 64);
    expect(lit()).toEqual(REST);
    await unmount();
  });

  it('gives the lamps back when a throw is withdrawn, and when a low card cuts a bomb short', async () => {
    const { landing, pass, lit, falls, unmount } = await table();
    await falls(-60);
    await falls(OVER);
    await pass(32);
    expect(lit()).toEqual(REST);
    await act(async () => fireLanding(landing, { cards: 4, tier: 'bomb' }));
    await pass(300);
    await act(async () => fireLanding(landing, { cards: 1, tier: 'single' }));
    await pass(400);
    expect(lit()).toEqual(REST);
    await unmount();
  });

  it('lights the cloth in full for one of two bombs within a second, and never for a player whom flashes trouble', async () => {
    const { landing, pass, cloth, unmount } = await table();
    const lands = async (after: number) => {
      await pass(after);
      await act(async () => fireLanding(landing, { cards: 4, tier: 'bomb' }));
      await pass(48);
      return cloth();
    };
    expect(await lands(0)).toBeGreaterThan(0.6);
    await pass(332);
    const left = cloth();
    expect(await lands(0)).toBeLessThanOrEqual(left);
    expect(await lands(1000)).toBeGreaterThan(0.6);
    await act(async () => setReduceFlashes(true));
    expect(await lands(2000)).toBeLessThan(0.1);
    await act(async () => setReduceFlashes(false));
    expect(await lands(2000)).toBeGreaterThan(0.6);
    await unmount();
  });

  it('hands over what a fall had darkened when it lands as another show', async () => {
    const { landing, pass, lit, falls, unmount } = await table();
    await act(async () => fireLanding(landing, { cards: 4, tier: 'bomb' }));
    await pass(960);
    await falls(-60);
    expect(lit()[0]).toBe(1);
    await act(async () => fireLanding(landing, { cards: 4, tier: 'bomb' }));
    let was = lit()[0];
    expect(was).toBeGreaterThan(0.8);
    for (let ms = 0; ms < 240; ms += 16) {
      await pass(16);
      expect(was - lit()[0]).toBeLessThan(0.21);
      was = lit()[0];
    }
    expect(was).toBe(0);
    await unmount();
  });

  it('leaves the light to the newest throw when an older play comes to rest or goes', async () => {
    const of = (key: string, ms: number): Falling => ({ key, rollMs: 0, force: 'bomb', height: 0, by: 'top', lies: { x: 0, y: 0, span: 0 }, ms });
    const falling = makeMutable<Falling | null>(null);
    fallsOn(falling, of('older', -20));
    fallsOn(falling, of('newer', -200));
    fallsOn(falling, of('older', OVER));
    stopsFalling(falling, 'older');
    expect(falling.get()).toEqual(of('newer', -200));
    fallsOn(falling, of('newer', OVER));
    expect(falling.get()?.ms).toBe(OVER);
    stopsFalling(falling, 'newer');
    expect(falling.get()).toBeNull();
  });

  it('takes no cue under a brighter play or while nothing is drawn, and says so', async () => {
    const landing = makeMutable(NO_LANDING);
    const { result, unmount } = await renderHook(() => useShowClock(landing, useLamps('right'), 'right'));
    const cued = async () => {
      let took = false;
      await act(async () => void (took = result.current.cue('pass', 'left')));
      return took;
    };
    expect(await cued()).toBe(true);
    const seen = AppState.currentState;
    AppState.currentState = 'background';
    try {
      expect(await cued()).toBe(false);
    } finally {
      AppState.currentState = seen;
    }
    await act(async () => fireLanding(landing, { cards: 4, tier: 'bomb' }));
    await act(async () => void jest.advanceTimersByTime(48));
    expect(await cued()).toBe(false);
    await unmount();
  });

  it('lights a taken trick and leaves a bomb its light', async () => {
    const { landing, pass, lit, cue, unmount } = await table();
    await cue('pass');
    await pass(100);
    await cue('taken');
    await pass(560);
    expect(lit().at(-1)).toBeGreaterThan(0.3);
    await pass(600);
    expect(lit()).toEqual(REST);
    await act(async () => fireLanding(landing, { cards: 4, tier: 'bomb' }));
    await pass(48);
    await cue('taken');
    await pass(32);
    expect(lit()[1]).toBeGreaterThan(0.5);
    await unmount();
  });

  it('keeps a light on who is down to one card, under a play and after it, and lets it go', async () => {
    const landing = makeMutable(NO_LANDING);
    const { result, rerender, unmount } = await renderHook(({ lasts }: { lasts: FlyDirection[] }) => {
      const lamps = useLamps('right');
      return { lamps, ...useShowClock(landing, lamps, 'right', standingOf(lasts, [])) };
    }, { initialProps: { lasts: [] as FlyDirection[] } });
    const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
    const left = () => result.current.lamps.own.left.get();
    await pass(100);
    expect(left()).toBe(0);
    await rerender({ lasts: ['left'] });
    await pass(700);
    const kept = left();
    expect(kept).toBeGreaterThan(0.2);
    await act(async () => fireLanding(landing, { cards: 1, tier: 'single' }));
    await pass(700);
    expect(left()).toBe(kept);
    await act(async () => result.current.hurry(1));
    await pass(400);
    expect(result.current.late.get()).toBeGreaterThan(0.9);
    await act(async () => result.current.hurry(0));
    await rerender({ lasts: [] });
    await pass(700);
    expect([left(), result.current.dark.get()]).toEqual([0, 0]);
    await unmount();
  });

  it('never goes dark and only half as bright under reduced motion, and says nothing for a play caught up on', async () => {
    await setMotion('on');
    const { landing, pass, lit, unmount } = await table();
    await act(async () => fireLanding(landing, { cards: 4, tier: 'bomb' }));
    const seen: number[][] = [];
    for (let i = 0; i < 60; i++) {
      await pass(16);
      seen.push(lit());
    }
    expect(Math.max(...seen.map(([dip]) => dip))).toBe(0);
    expect(Math.max(...seen.map(([, swell]) => swell))).toBeLessThanOrEqual(0.4);
    await act(async () => { landing.value = { ...landing.value, seq: landing.value.seq + 1, catchUp: true }; });
    await pass(48);
    expect(lit()).toEqual(REST);
    await unmount();
  });
});
