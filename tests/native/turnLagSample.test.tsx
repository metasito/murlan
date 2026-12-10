// The chip-lag sample reads the table's own countdown, so a window the table holds is a window the sample holds (#2188).
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { DiagRow } from '@/lib/diagnostics';
import type { Card, GameState, LastMove, Player } from '@/lib/game/gameEngine';
import type { TurnTimerConfig } from '@/components/turnTimerUi';
import { aThreePlayed } from '../support/game';

const mockRows: DiagRow[] = [];
jest.mock('@/lib/diagnostics/recorder', () => ({ recorder: { push: (row: DiagRow) => mockRows.push(row), postTo: () => {} } }));

const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 34, bottom: 0 } };
const card = (id: string, rank: Card['rank']): Card => ({ id, rank, suit: 'hearts', isJoker: false });
const NAMES = ['Ana', 'Besi', 'Cimi', 'Drin'];
const seat = (i: number): Player => ({ id: `player_${i}`, name: NAMES[i], hand: [card(`3_${i}`, '3'), card(`4_${i}`, '4')], type: 'human' });

const onMove = (currentTurnIndex: number, lastMove: LastMove): GameState => ({
  players: [0, 1, 2, 3].map(seat),
  currentTurnIndex,
  lastPlayedCombination: { type: 'single', cards: [card('K_hearts', 'K')], strength: 13 },
  lastPlayedBy: 0,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove,
});
const BESI = onMove(1, { seq: 1, kind: 'play', seat: 0 });
const CIMI = onMove(2, { seq: 2, kind: 'pass', seat: 1, closedTrick: false });

const lagRows = () => mockRows.filter((row) => row.k === 'turnLag');
const timer = (held: boolean): TurnTimerConfig => ({ seconds: 30, table: 'online', held });

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

describe("the turn chip's lag sample", () => {
  let diagnostics: typeof import('@/lib/diagnostics');
  let table: (state: GameState, t: TurnTimerConfig) => React.ReactElement;

  beforeEach(() => {
    jest.useFakeTimers();
    mockRows.length = 0;
    process.env.EXPO_PUBLIC_DIAGNOSTICS = '1';
    diagnostics = require('@/lib/diagnostics');
    const { GameTable } = require('@/components/GameTable') as typeof import('@/components/GameTable');
    table = (gameState, turnTimer) => (
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable ownLink="up" catchUp={false} gameState={gameState} viewerSeat={0} onPlay={() => {}} onPass={() => {}} onQuit={() => {}} onExchangeGive={() => {}} turnTimer={turnTimer} />
      </SafeAreaProvider>
    );
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("at an auto-pass, is what the passed seat's window still had, though the next turn's state came first", async () => {
    const view = await render(table(BESI, timer(false)));
    await advance(26_000);
    await view.rerender(table(CIMI, timer(false)));
    await advance(600);
    diagnostics.turnLagAutoPassed('Besi');
    expect(lagRows()).toEqual([expect.objectContaining({ ms: 3_400 })]);
    await view.unmount();
  });

  it('leaves out the time the table held the window', async () => {
    const view = await render(table(BESI, timer(true)));
    await advance(10_000);
    await view.rerender(table(BESI, timer(false)));
    await advance(16_000);
    await view.rerender(table(CIMI, timer(false)));
    await advance(600);
    diagnostics.turnLagAutoPassed('Besi');
    expect(lagRows()).toEqual([expect.objectContaining({ ms: 13_400 })]);
    await view.unmount();
  });

  it('takes no sample while the window is held', async () => {
    const view = await render(table(BESI, timer(true)));
    await advance(5_000);
    diagnostics.turnLagAutoPassed('Besi');
    expect(lagRows()).toEqual([]);
    await view.unmount();
  });
});
