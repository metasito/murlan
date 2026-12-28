import { beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { DiagRow } from '@/lib/diagnostics';
import type { BenchContext } from '@/lib/diagnostics/bench';
import type { GameState } from '@/lib/game/gameEngine';

const mockRows: DiagRow[] = [];
jest.mock('@/lib/diagnostics/recorder', () => ({ recorder: { push: (row: DiagRow) => mockRows.push(row) } }));

type Scenario = (ctx: BenchContext) => Promise<void>;
let scenarios: Map<string, Scenario>;

beforeAll(() => {
  process.env.EXPO_PUBLIC_DIAGNOSTICS = '1';
  require('@/lib/diagnostics/scenarios/threadLoad');
  scenarios = new Map((require('@/lib/diagnostics/bench') as typeof import('@/lib/diagnostics/bench')).benchScenarios());
});

let log: string[];
let shown: GameState[];
let untils: number[];

const table: BenchContext = {
  params: {},
  showTable: async (state) => {
    if (state) shown.push(state);
    log.push(state ? 'table' : 'no table');
  },
  sleep: async (ms) => void log.push(`sleep ${ms}`),
  frames: (on, until) => {
    log.push(`frames ${on}`);
    if (until !== undefined) untils.push(until);
  },
  armFrames: async (on) => void log.push(`arm ${on}`),
  gallery: {},
  showNotice: () => {},
};

const cardsInHand = (s: GameState) => s.players.reduce((n, p) => n + p.hand.length, 0);

describe('the thread-load scenarios drive and record', () => {
  beforeEach(() => {
    mockRows.length = 0;
    log = [];
    shown = [];
    untils = [];
  });

  it('throwStalls records one throw per card play of one bot round, never a pass, each with 1300 ms of frames', async () => {
    await scenarios.get('throwStalls')!(table);
    const plays = shown.slice(1).filter((s, i) => cardsInHand(s) < cardsInHand(shown[i])).length;
    const passes = shown.slice(1).filter((s, i) => cardsInHand(s) === cardsInHand(shown[i])).length;
    const throws = mockRows.filter((r) => r.k === 'throw').length;
    expect(passes).toBeGreaterThan(0);
    expect(throws).toBe(plays);
    const toggles = log.filter((l) => l.startsWith('frames'));
    expect(toggles).toEqual([...Array.from({ length: throws }, () => ['frames true', 'frames false']).flat(), 'frames false', 'frames false']);
    expect(log.filter((l) => l === 'sleep 1300')).toHaveLength(throws);
    expect(untils).toEqual(mockRows.flatMap((r) => (r.k === 'throw' ? [r.t + 1200] : [])));
    expect(log.at(-1)).toBe('arm false');
  });

  it('arms the frame loop before its first window and disarms it after the last', async () => {
    await scenarios.get('throwStalls')!(table);
    expect(log.filter((l) => l.startsWith('arm'))).toEqual(['arm true', 'arm false']);
    expect(log[0]).toBe('arm true');
    expect(log.at(-1)).toBe('arm false');
  });

  it('a throwStalls that fails mid-window leaves no pending close to shut the next scenario\'s window', async () => {
    const pending: (() => void)[] = [];
    let steps = 0;
    const failing: BenchContext = {
      ...table,
      sleep: (ms) => (ms === 1300 ? new Promise<void>((r) => pending.push(r)) : Promise.resolve()),
      showTable: async (state) => {
        if (state && ++steps === 3) throw new Error('boom');
        log.push(state ? 'table' : 'no table');
      },
    };
    await expect(scenarios.get('throwStalls')!(failing)).rejects.toThrow('boom');
    expect(pending.length).toBeGreaterThan(0);
    log = [];
    pending.forEach((r) => r());
    await new Promise((r) => setTimeout(r, 0));
    expect(log).toEqual([]);
  });

  it('throwStalls closes the recording and clears the table when the drive fails', async () => {
    let steps = 0;
    const failing: BenchContext = {
      ...table,
      showTable: async (state) => {
        if (state && ++steps === 3) throw new Error('boom');
        log.push(state ? 'table' : 'no table');
      },
    };
    await expect(scenarios.get('throwStalls')!(failing)).rejects.toThrow('boom');
    expect(log.filter((l) => l.startsWith('frames')).at(-1)).toBe('frames false');
    expect(log.slice(-3)).toEqual(['no table', 'frames false', 'arm false']);
  });
});
