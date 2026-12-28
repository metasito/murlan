// tests/native/dealHeard.test.tsx — a deal is heard off the clock its cards move by: a frame that comes late neither jumps the cards
// nor piles their sounds up, long gaps keep it near the true time, and a viewer who touches the table has the rest of it at once.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, render } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';

import { DealFlights, type DealSound } from '@/components/table/deal';
import { Motion } from '@/lib/tokens';
import { FRAME_MS } from './helpers/frames';

const card = (at: number): DealSound => ({ at, fans: false, gain: 1, felt: false });
const HEARD = [...Array.from({ length: 12 }, (_, i) => card(500 + i * 100)), { ...card(1800), fans: true }];
const END = 2200;

describe('what is heard of a deal', () => {
  const clock = makeMutable(-1);
  const pace = makeMutable(1);
  const onLanded = jest.fn();
  const onStarted = jest.fn();
  let offset = 0;
  let heard: { sound: DealSound; at: number; aheadOfCards: number }[];
  const deal = () => {
    clock.value = -1;
    pace.value = 1;
    onLanded.mockClear();
    onStarted.mockClear();
    heard = [];
    return render(
      <DealFlights
        cards={[]}
        scale={1}
        clock={clock}
        pace={pace}
        heard={HEARD}
        startMs={0}
        endMs={END}
        onStarted={onStarted}
        onHeard={(sound, at) => heard.push({ sound, at, aheadOfCards: sound.at - clock.value })}
        onLanded={onLanded}
      />
    );
  };
  const frame = () => act(async () => jest.advanceTimersByTime(FRAME_MS));
  const run = async (ms: number) => {
    for (let t = 0; t < ms; t += FRAME_MS) await frame();
  };

  beforeEach(() => {
    jest.useFakeTimers();
    offset = 0;
    const real = performance.now.bind(performance);
    jest.spyOn(performance, 'now').mockImplementation(() => real() + offset);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('sends each sound once, in order, just ahead of its card', async () => {
    const view = await deal();
    await run(END + 200);
    expect(heard.map((h) => h.sound)).toEqual(HEARD);
    for (const h of heard) expect(h.aheadOfCards).toBeGreaterThan(50);
    const gaps = heard.slice(1, 12).map((h, i) => h.at - heard[i].at);
    for (const g of gaps) expect(Math.abs(g - 100)).toBeLessThan(FRAME_MS);
    expect(onLanded).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  const stall = async (ms: number) => {
    jest.setSystemTime(Date.now() + ms);
    offset += ms;
    await frame();
  };

  it('takes a late frame in its stride, and makes the time up', async () => {
    const view = await deal();
    await run(700);
    const [before, sentBefore] = [clock.value, heard.length];
    await stall(200);
    expect(clock.value - before).toBeLessThan(80);
    expect(heard.length - sentBefore).toBeLessThanOrEqual(1);
    await run(END + 600);
    expect(heard.map((h) => h.sound)).toEqual(HEARD);
    await view.unmount();
  });

  it('is never further behind than its lag, however far apart the frames come, and never piles its sounds up', async () => {
    const view = await deal();
    await frame();
    const from = performance.now();
    while (onLanded.mock.calls.length === 0 && performance.now() - from < END * 3) {
      await stall(192 - FRAME_MS);
      expect(performance.now() - from - clock.value).toBeLessThanOrEqual(Motion.deal.lag + FRAME_MS);
    }
    expect(performance.now() - from).toBeLessThanOrEqual(END + Motion.deal.lag + 192);
    expect(heard.length).toBeGreaterThan(0);
    heard.slice(1).forEach((h, i) => expect(h.at - heard[i].at).toBeGreaterThan(50));
    await view.unmount();
  });

  it('is over, in silence, for a viewer back from the background', async () => {
    const view = await deal();
    await run(700);
    const sent = heard.length;
    await stall(30_000);
    expect(onLanded).toHaveBeenCalledTimes(1);
    expect(heard.length).toBe(sent);
    await view.unmount();
  });

  it('is over on its first frame when it was dealt in the background', async () => {
    const view = await deal();
    await stall(30_000);
    expect(onLanded).toHaveBeenCalledTimes(1);
    expect([heard, onStarted.mock.calls]).toEqual([[], []]);
    await view.unmount();
  });

  it('runs out at once for a viewer who wants to play, silent but for the hand opening', async () => {
    const view = await deal();
    await run(700);
    const cards = heard.length;
    pace.value = 5;
    await run(400);
    expect(onLanded).toHaveBeenCalledTimes(1);
    expect(heard.slice(cards).map((h) => h.sound)).toEqual([HEARD.at(-1)]);
    await view.unmount();
  });
});
