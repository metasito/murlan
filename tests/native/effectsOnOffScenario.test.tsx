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
let own: typeof import('@/lib/diagnostics/scenarios/effectsOnOff');

beforeAll(() => {
  process.env.EXPO_PUBLIC_DIAGNOSTICS = '1';
  diagnostics = require('@/lib/diagnostics');
  bench = require('@/lib/diagnostics/bench');
  own = require('@/lib/diagnostics/scenarios/effectsOnOff');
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

it('plays effects on, off, off with the screen timed, and on again, and puts everything back', async () => {
  const off = jest.spyOn(diagnostics, 'setEffectsOff');
  const pace: boolean[] = [];
  const said: string[] = [];
  const ctx: BenchContext = {
    params: { rounds: '1' },
    showTable: async () => {},
    showPace: (on) => void pace.push(on),
    report: (text) => void said.push(text),
    sleep: async () => {},
    frames: (on) => {
      if (on) return;
      diagnostics.diag(landing(0));
      diagnostics.diag(frame(10, 10));
      diagnostics.diag({ k: 'sys', t: 0, battery: 1, charging: false, thermal: 1, lowPower: false, maxFps: 120, cpuMs: 0, gpuMb: 0 });
    },
    armFrames: async () => {},
    gallery: {},
    showNotice: () => {},
  };
  await new Map(bench.benchScenarios()).get('effectsOnOff')!(ctx);
  expect(off.mock.calls.map(([on]) => on)).toEqual([false, true, true, false, false]);
  expect(pace).toEqual([false, false, true, false, false]);
  const lines = said[0].split('\n');
  expect(lines).toHaveLength(6);
  expect(lines[1]).toBe('Effects on|0.0 %|10 ms|0 ms|100 /s');
  expect(lines[5]).toContain('up to 120 a second. Heat warm before, warm after. Low Power Mode off.');
  expect(mockRows).toContainEqual(expect.objectContaining({ k: 'figures', text: said[0] }));
  off.mockRestore();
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
