import { beforeAll, expect, it, jest } from '@jest/globals';
import type { DiagRow } from '@/lib/diagnostics';
import type { BenchContext } from '@/lib/diagnostics/bench';
import type { GameState } from '@/lib/game/gameEngine';

const mockRows: DiagRow[] = [];
jest.mock('@/lib/diagnostics/recorder', () => ({ recorder: { push: (row: DiagRow) => mockRows.push(row) } }));

let scenarios: Map<string, (ctx: BenchContext) => Promise<void>>;

beforeAll(() => {
  process.env.EXPO_PUBLIC_DIAGNOSTICS = '1';
  require('@/lib/diagnostics/scenarios');
  scenarios = new Map((require('@/lib/diagnostics/bench') as typeof import('@/lib/diagnostics/bench')).benchScenarios());
});

it('realTable plays every moment by the rules, frames all but the rest, and ends a round that pays points, and deals the next onto the same table', async () => {
  const tables: (GameState | null)[] = [];
  const paid: (Record<string, number> | undefined)[] = [];
  const next: (boolean | undefined)[] = [];
  const log: string[] = [];
  await scenarios.get('realTable')!({
    params: { rounds: '1', play: '0' },
    showTable: async (state, points, dealt) => {
      tables.push(state);
      paid.push(points);
      next.push(dealt);
    },
    sleep: async () => {},
    frames: (on) => void log.push(`frames ${on}`),
    armFrames: async (on) => void log.push(`arm ${on}`),
    gallery: {},
    showNotice: () => {},
  });
  expect(mockRows.flatMap((r) => (r.k === 'moment' && r.phase === 'end' ? [r.name] : []))).toEqual(['deal', 'rest', 'own card', 'three bots', 'bomb', 'joker', 'last card to podium', 'next deal']);
  expect(log.filter((l) => l === 'frames true')).toHaveLength(7);
  expect(tables.at(-3)?.roundOver).toBe(true);
  expect(Object.keys(paid.at(-3) ?? {})).toHaveLength(4);
  expect(tables.at(-2)?.lastMove.kind).toBe('deal');
  expect(next.at(-2)).toBe(true);
  expect(tables.at(-1)).toBeNull();
  expect(log.at(-1)).toBe('arm false');
});
