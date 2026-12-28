// tests/native/botMoveCost.compiled.test.tsx — what one bot move costs the table, under the React
// Compiler the app ships with: a commit that only moves a flight or the turn renders no child whose
// props it left alone.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React, { Profiler, type ProfilerOnRenderCallback } from 'react';
import { act, render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { GameState } from '@/lib/game/gameEngine';
import { botRound, STEP_MS } from './helpers/botRound';
import { settle } from './helpers/feedback';

const mockRenders: Record<string, number> = {};
const onCommit: ProfilerOnRenderCallback = (id) => {
  mockRenders[id] = (mockRenders[id] ?? 0) + 1;
};

function mockCount(name: string, p: { place?: string }) {
  const key = p.place === undefined ? name : `${name}:${p.place}`;
  mockRenders[key] = (mockRenders[key] ?? 0) + 1;
}
function mockProfiled(path: string, names: string[]) {
  return (require('./helpers/renderCounts') as typeof import('./helpers/renderCounts')).renderCounts(path, names, mockCount);
}

jest.mock('@/components/table/seats', () => mockProfiled('@/components/table/seats', ['OpponentSeat']));
jest.mock('@/components/table/pile', () => mockProfiled('@/components/table/pile', ['LivePile']));
jest.mock('@/components/table/hand', () => mockProfiled('@/components/table/hand', ['StraightHand']));
jest.mock('@/components/table/handRow', () => mockProfiled('@/components/table/handRow', ['HandRow']));
// A hook of the table's own body, so its effect runs with every commit that drew the table.
jest.mock('@/components/table/useShownGate', () => {
  const { useEffect } = jest.requireActual('react') as typeof React;
  return { useShownGate: () => useEffect(() => mockCount('GameTable', {})) };
});
const mockStandings = new Set<object>();
const mockPresses = new Set<object>();
jest.mock('@/components/table/scorePill', () => {
  const R = jest.requireActual('react') as typeof React;
  const actual = jest.requireActual('@/components/table/scorePill') as { ScorePill: React.ComponentType<{ standings: object; onPress: object }> };
  const ScorePill = (p: { standings: object; onPress: object }) => {
    mockStandings.add(p.standings);
    mockPresses.add(p.onPress);
    return R.createElement(actual.ScorePill, p);
  };
  return { ...actual, ScorePill };
});
jest.mock('react-native-svg', () => {
  const R = jest.requireActual('react') as typeof React;
  const actual = jest.requireActual('react-native-svg') as { default: React.ComponentType<object> };
  const Svg = (p: object) => {
    mockRenders.Svg = (mockRenders.Svg ?? 0) + 1;
    return R.createElement(actual.default, p);
  };
  return { __esModule: true, ...actual, default: Svg, Svg };
});

const { GameTable } = require('@/components/GameTable') as typeof import('@/components/GameTable');

const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 34, bottom: 0 } };
const noop = () => {};
const scores = new Map<string, { scores: Record<string, number>; target: number }>();
const score = (s: GameState) => {
  const key = s.players.map((p) => p.id).join();
  if (!scores.has(key)) scores.set(key, { scores: Object.fromEntries(s.players.map((p) => [p.id, 0])), target: 51 });
  return scores.get(key)!;
};
const table = (s: GameState) => (
  <Profiler id="commits" onRender={onCommit}>
    <SafeAreaProvider initialMetrics={METRICS}>
      <GameTable gameState={s} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} placementPoints={{}} matchScore={score(s)} />
    </SafeAreaProvider>
  </Profiler>
);

type Cost = {
  commits: number;
  table: number;
  topSeat: number;
  sideSeats: number;
  LivePile: number;
  HandRow: number;
  StraightHand: number;
  hand: number;
  row: number;
  Svg: number;
  art: number;
};
const MOVES = 8;
const ids = (play: GameState['lastPlayedCombination']) => play?.cards.map((c) => c.id).join() ?? '';

/** A round in which the seat across takes a trick and leads the next inside the moves counted: the most a seat is ever told. */
function roundWonAcross(): GameState[] {
  for (;;) {
    const round = botRound();
    if (round.slice(1, MOVES).some((s) => s.lastPlayedCombination === null && s.currentTurnIndex === 2)) return round;
  }
}

async function costPerMove(): Promise<Cost[]> {
  const [dealt, ...moves] = roundWonAcross().map((s): GameState => JSON.parse(JSON.stringify(s)));
  const view = await render(table(dealt));
  await settle(3000);
  const costs: Cost[] = [];
  let prev = dealt;
  for (const s of moves.slice(0, MOVES)) {
    for (const k of Object.keys(mockRenders)) delete mockRenders[k];
    await act(async () => view.rerender(table(s)));
    await settle(STEP_MS);
    const { commits = 0, LivePile = 0, HandRow = 0, StraightHand = 0, Svg = 0 } = mockRenders;
    const topSeat = mockRenders['OpponentSeat:top'] ?? 0;
    const sideSeats = (mockRenders['OpponentSeat:left'] ?? 0) + (mockRenders['OpponentSeat:right'] ?? 0);
    const play = s.lastPlayedCombination;
    const thrown = play && ids(play) !== ids(prev.lastPlayedCombination) ? play.cards.length : 0;
    // Each thrown card is drawn on the pile and, small, in the bar. The turn coming or going, and a card leaving the hand, draw none of the hand's.
    const art = 2 * thrown;
    // The hand draws a change as it comes and again as its row follows (`useLaidHand`): the move, and with cards of its own gone the selection.
    const hand = prev.players[0].hand.length === s.players[0].hand.length ? 2 : 4;
    // The row is told besides of its lamp, lit or put out, and of nothing else the table draws.
    const row = hand + (prev.currentTurnIndex === 0 || s.currentTurnIndex === 0 ? 1 : 0);
    costs.push({ commits, table: mockRenders.GameTable ?? 0, topSeat, sideSeats, LivePile, HandRow, StraightHand, hand, row, Svg, art });
    prev = s;
  }
  await view.unmount();
  return costs;
}

const most = (costs: Cost[], k: keyof Cost) => Math.max(...costs.map((c) => c[k]));
const total = (costs: Cost[], k: keyof Cost) => costs.reduce((sum, c) => sum + c[k], 0);

describe('one bot move', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'warn').mockImplementation(noop);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('runs the table as the React Compiler compiled it', () => {
    const body = (GameTable as unknown as { type?: object }).type ?? GameTable;
    expect(String(body)).toMatch(/_compilerRuntime\.c\)\(\d+\)/);
  });

  it('renders the hand, the seats and the card art only on the commits that change them', async () => {
    mockStandings.clear();
    mockPresses.clear();
    const costs = await costPerMove();
    const commits = total(costs, 'commits');
    expect(mockStandings.size).toBeGreaterThan(0);
    expect(mockStandings.size).toBeLessThanOrEqual(MOVES + 1);
    expect(mockPresses.size).toBe(1);
    expect(total(costs, 'Svg')).toBeGreaterThan(0);
    expect(costs.filter((c) => c.Svg > c.art)).toEqual([]);
    expect(costs).toHaveLength(MOVES);
    expect(most(costs, 'commits')).toBeGreaterThanOrEqual(3);
    // The move and what the words say of it: neither a flight's start nor its landing, nor the turn passing on.
    expect(most(costs, 'table')).toBe(2);
    expect(most(costs, 'LivePile')).toBeGreaterThanOrEqual(2);
    expect(costs.filter((c) => c.StraightHand > c.hand)).toEqual([]);
    expect(costs.filter((c) => c.HandRow > c.row)).toEqual([]);
    expect(total(costs, 'LivePile')).toBeLessThan(commits);
    expect(total(costs, 'topSeat')).toBeGreaterThan(0);
    expect(most(costs, 'topSeat')).toBeLessThanOrEqual(2);
    expect(most(costs, 'sideSeats')).toBeLessThanOrEqual(4);
  }, 120_000);
});
