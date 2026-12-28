import { beforeAll, expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';
import type { DiagRow } from '@/lib/diagnostics';
import type { BenchContext } from '@/lib/diagnostics/bench';

const mockRows: DiagRow[] = [];
jest.mock('@/lib/diagnostics/recorder', () => ({ recorder: { push: (row: DiagRow) => mockRows.push(row), postTo: () => {} } }));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: () => {} }));
jest.mock('expo-router', () => ({
  router: { replace: () => {} },
  useLocalSearchParams: () => ({ scenario: 'effectsOnOff', capture: '0' }),
}));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);
jest.mock('@/components/GameTable', () => ({ GameTable: () => null }));

let diagnostics: typeof import('@/lib/diagnostics');
let bench: typeof import('@/lib/diagnostics/bench');
let own: typeof import('@/lib/diagnostics/phoneFigures');

beforeAll(() => {
  process.env.EXPO_PUBLIC_DIAGNOSTICS = '1';
  diagnostics = require('@/lib/diagnostics');
  bench = require('@/lib/diagnostics/bench');
  own = require('@/lib/diagnostics/phoneFigures');
  require('@/lib/diagnostics/scenarios/effectsOnOff');
});

const frame = (t: number, dt: number): DiagRow => ({ k: 'frame', t, dt });
const landing = (t: number): DiagRow => ({ k: 'trigger', t, name: 'flightContact' });

it('reads the second after each landing and nothing else', () => {
  const rows = [frame(50, 900), landing(100), frame(120, 20), frame(220, 100), frame(1101, 500), landing(5000), frame(5020, 20), frame(5040, 20)];
  const of = own.landingFigures(rows)!;
  expect(of.latePct).toBe(25);
  expect(of.longestMs).toBe(100);
  expect(of.waitedMs).toBeCloseTo((100 - 1000 / 60) / 2);
  expect(of.fps).toBe(25);
  expect(own.landingFigures([landing(100)])).toBeNull();
});

it('a counter is read between its samples, and one that never moves is not told rather than 0', () => {
  const rising = [{ t: 0, v: 0 }, { t: 1000, v: 100 }, { t: 2000, v: 300 }];
  expect(own.perSecond(rising, [{ from: 500, to: 1500 }])).toBe(150);
  expect(own.perSecond(rising, [{ from: 0, to: 500 }, { from: 1000, to: 1500 }])).toBe(150);
  expect(own.perSecond(rising.map(({ t }) => ({ t, v: 0 })), [{ from: 0, to: 2000 }])).toBeNull();
  expect(own.perSecond(rising.map(({ t }) => ({ t, v: undefined })), [{ from: 0, to: 2000 }])).toBeNull();
});

it('times the screen by the narrowest canvas alone, leaving out what was never shown', () => {
  const row: DiagRow = { k: 'drawablesShown', t: 1000, at: [-50, -40, 0, -33, -10], wide: [24, 900, 24, 24, 24] };
  const gaps = own.shownGaps([row], [{ from: 0, to: 2000 }]);
  expect(gaps).toEqual([17, 23]);
  expect(own.latePct(gaps)).toBe(0);
  expect(own.latePct([])).toBeNull();
});

it('adds up a thread by its name, whatever second it last ran in', () => {
  const rows: DiagRow[] = [
    { k: 'threads', t: 0, ms: { '1 main': 0, '2 unnamed': 0, '3 unnamed': 0 } },
    { k: 'threads', t: 1000, ms: { '1 main': 500, '2 unnamed': 100 } },
    { k: 'threads', t: 2000, ms: { '1 main': 1000, '2 unnamed': 200, '3 unnamed': 100 } },
  ];
  expect(own.threadFigures(rows, [{ from: 0, to: 2000 }])).toEqual({ main: 50, unnamed: 15 });
});

it('plays on, off, off, on, then with the screen timed, then bare, and puts everything back', async () => {
  const off = jest.spyOn(diagnostics, 'setEffectsOff');
  const { probe } = require('@/lib/diagnostics/probe') as typeof import('@/lib/diagnostics/probe');
  jest.spyOn(probe, 'census').mockResolvedValue({ layers: 7 });
  const saved = jest.spyOn(probe, 'saveReport').mockResolvedValue();
  const pace: boolean[] = [];
  const said: string[] = [];
  const ctx: BenchContext = {
    params: {},
    showTable: async () => {},
    showPace: (on) => void pace.push(on),
    report: (text) => void said.push(text),
    // Of some length: a half is told from the next by the time between them.
    sleep: () => new Promise((r) => setTimeout(r, 2)),
    frames: (on) => {
      if (on) return;
      const t = performance.now();
      diagnostics.diag(landing(t - 0.002));
      diagnostics.diag(frame(t - 0.001, 10));
      diagnostics.diag({ k: 'sys', t, battery: 1, charging: false, thermal: 1, lowPower: false, maxFps: 120, cpuMs: 0, gpuMb: 0 });
    },
    armFrames: async () => {},
    gallery: {},
    showNotice: () => {},
  };
  await new Map(bench.benchScenarios()).get('effectsOnOff')!(ctx);
  expect(off.mock.calls.map(([on]) => on)).toEqual([false, true, true, false, false, true, false, false]);
  expect(pace).toEqual([false, false, false, false, true, true, false, false]);
  const lines = said[0].split('\n');
  expect(lines[1]).toBe('Late frames after a landing|0.0 %|0.0 %');
  expect(lines[7]).toBe('Processor, of one core|not available|not available');
  expect(lines.at(-1)).toBe('Heat warm to warm. Battery 100 % to 100 %. Low Power Mode off. Up to 120 a second.');
  expect(mockRows).toContainEqual(expect.objectContaining({ k: 'figures', text: said[0] }));
  const moments = mockRows.flatMap((r) => (r.k === 'stretch' && r.half === 'off' ? [r.moment] : []));
  expect(moments).toEqual(['all', 'deal', 'rest', 'own card', 'three bots', 'bomb', 'joker', 'last card to podium', 'next deal', 'straight', 'pair', 'royal straight']);
  const kept = saved.mock.calls[0][0].split('\n').map((line) => JSON.parse(line) as DiagRow);
  expect(kept[0]).toEqual({ k: 'figures', text: said[0] });
  expect(kept.filter((r) => r.k === 'phone')).toHaveLength(1);
  expect(kept.flatMap((r) => (r.k === 'census' ? [[r.moment, r.of.layers]] : []))).toEqual([['deal', 7], ['own card', 7], ['three bots', 7], ['bomb', 7]]);
  expect(kept.filter((r) => r.k === 'moment' && r.round === 0)).toEqual([]);
  jest.restoreAllMocks();
});

it('the bench page ends on the figures and nothing else', async () => {
  bench.registerBenchScenario('effectsOnOff', async (ctx) => ctx.report?.('After a landing|late\nEffects on|3.0 %\nios 27'));
  const { BenchScreen } = require('@/components/BenchScreen') as typeof import('@/components/BenchScreen');
  const screen = await render(<BenchScreen />);
  const ended = () => mockRows.some((r) => r.k === 'run' && r.phase === 'end');
  for (let i = 0; i < 200 && !ended(); i++) await act(async () => new Promise((r) => setTimeout(r, 10)));
  expect(screen.getByText('3.0 %')).toBeTruthy();
  expect(screen.getByText('ios 27')).toBeTruthy();
  expect(screen.getAllByRole('button')).toHaveLength(1);
  await screen.unmount();
});
