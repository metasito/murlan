// tests/native/particleLayerTrace.test.tsx — the native effects layer: its counts in the trace, as the web layer's, no
// frame stepped while nothing flies (rule 51), and its views there before a contact and gone after it.
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React from 'react';
import { act, render } from '@testing-library/react-native';
import type { ParticleEmitter, ParticleSpawn } from '@/components/table/particles';

const mockSources = new Map<string, () => unknown>();
jest.mock('@/lib/e2eTrace', () => ({
  useTraceSource: (field: string, read: () => unknown) => mockSources.set(field, read),
  traceOnset: (...onset: string[]) => mockOnsets.push(onset.join(':')),
}));
const mockOnsets: string[] = [];

let mockLaid = 0;
jest.mock('@/components/table/particleSprites', () => {
  const actual = jest.requireActual<typeof import('@/components/table/particleSprites')>('@/components/table/particleSprites');
  return { ...actual, layout: (...args: Parameters<typeof actual.layout>) => (mockLaid++, actual.layout(...args)) };
});

import { makeMutable } from 'react-native-reanimated';
import { ParticleLayer } from '@/components/table/particleLayer';
import type { Flight, PileStore } from '@/components/table/pile';
import { PARTICLE_BUDGET } from '@/components/table/particles';
import type { Falling } from '@/components/table/showClock';
import { NO_LANDING } from '@/components/table/useFlightClock';
import { card, fireLanding, flightOf } from './helpers/landing';
import { setMotion } from './harness/env';

const PLACE = { falling: makeMutable<Falling | null>(null), room: { width: 844, height: 390 }, rim: { x: 140, y: 80, w: 560, h: 310 }, scale: 1, dust: '#C4E8CE' };
const DUST: ParticleSpawn = { x: 0, y: 0, life: 1, size: 1 };
const live = () => mockSources.get('live')?.() as number;

describe('the native effects layer', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockOnsets.length = 0;
  });
  afterEach(async () => {
    jest.useRealTimers();
    await setMotion('off');
  });
  const frames = async (n: number) => {
    const before = mockLaid;
    for (let i = 0; i < n; i++) await act(async () => jest.advanceTimersByTime(16));
    return mockLaid - before;
  };

  it('traces its live and dropped counts within the one budget', async () => {
    const ref = React.createRef<ParticleEmitter>();
    const view = await render(<ParticleLayer ref={ref} {...PLACE} landing={makeMutable(NO_LANDING)} />);
    expect(live()).toBe(0);
    await act(async () => ref.current!.emit(Array.from({ length: PARTICLE_BUDGET + 3 }, () => DUST)));
    expect(live()).toBe(PARTICLE_BUDGET);
    expect(mockSources.get('dropped')?.()).toBe(3);
    await view.unmount();
  });

  it('steps nothing at rest, every frame while a bomb flies, and nothing again once it is spent', async () => {
    const landing = makeMutable(NO_LANDING);
    const view = await render(<ParticleLayer {...PLACE} landing={landing} />);
    expect(await frames(60)).toBe(0);
    await act(async () => fireLanding(landing, { cards: 4, heavy: true }));
    expect(live()).toBeGreaterThan(30);
    expect(await frames(20)).toBeGreaterThan(17);
    expect(mockOnsets).toEqual(['moment:bombFx']);
    await frames(120);
    expect(live()).toBe(0);
    expect(await frames(60)).toBe(0);
    await view.unmount();
  });

  it('has a view ready for each piece before the contact, and none once the last is spent', async () => {
    let flights: readonly Flight[] = [];
    let told = () => {};
    const pile: PileStore = { get: () => ({ trick: { plays: [], swept: null }, flights }), subscribe: (l) => ((told = l), () => {}) };
    const landing = makeMutable(NO_LANDING);
    const view = await render(<ParticleLayer {...PLACE} pile={pile} landing={landing} />);
    const views = () => view.queryByTestId('particles', { includeHiddenElements: true })?.children.length ?? 0;
    const fly = (next: readonly Flight[]) => act(async () => {
      flights = next;
      told();
    });
    expect(views()).toBe(0);
    const hand = ['3', '4', '5', '6'].map((rank) => card(rank, rank as '3', 'spades'));
    const bomb = flightOf('b', hand, hand.map(() => ({ x: 0, y: 0, rot: 0, scale: 1 })));
    await fly([{ ...bomb, landing: { ...bomb.landing, tier: 'bomb', heavy: true } }]);
    await frames(5);
    const ready = views();
    await act(async () => fireLanding(landing, { key: 'b', cards: 4, heavy: true }));
    expect(live()).toBeGreaterThan(30);
    expect(ready).toBeGreaterThanOrEqual(live());
    await fly([]);
    await frames(150);
    expect(views()).toBe(0);
    await view.unmount();
  });

  it('throws nothing under reduced motion, nor for a card caught up on the way back', async () => {
    const landing = makeMutable({ ...NO_LANDING, catchUp: true });
    const view = await render(<ParticleLayer {...PLACE} landing={landing} />);
    await act(async () => {
      landing.value = { ...landing.value, seq: 1, tier: 'bomb', cards: 4 };
    });
    expect(live()).toBe(0);
    await view.unmount();
    await setMotion('on');
    const still = makeMutable(NO_LANDING);
    const again = await render(<ParticleLayer {...PLACE} landing={still} />);
    await act(async () => fireLanding(still, { cards: 4, heavy: true }));
    expect(live()).toBe(0);
    expect(await frames(10)).toBe(0);
    await again.unmount();
  });
});
