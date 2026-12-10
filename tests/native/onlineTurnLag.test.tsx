import { describe, it, expect, jest } from '@jest/globals';
import { renderAppHook } from './harness/renderApp';

import type { WireGameState } from '@/shared/protocol';
import { useOnlineTable } from '@/context/onlineGameHooks';
import { aThreePlayed } from '../support/game';

const rows: unknown[] = [];

jest.mock('@/lib/diagnostics', () => ({
  ...jest.requireActual<object>('@/lib/diagnostics'),
  DIAGNOSTICS: true,
  diag: (row: unknown) => rows.push(row),
}));

const state = (currentTurnIndex: number, turnDeadlineMs: number, turnSecondsRemaining: number): WireGameState => ({
  players: [
    { id: 'player_0', name: 'Ana', hand: [], type: 'human', handCount: 0, vacated: false },
    { id: 'player_1', name: 'Besi', hand: [], type: 'human', handCount: 0, vacated: false },
  ],
  currentTurnIndex,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: currentTurnIndex, kind: 'deal' },
  turn: String(currentTurnIndex),
  viewerSeatIndex: 0,
  turnDeadlineMs,
  turnSecondsRemaining,
});

describe('the turn chip lag sample', () => {
  it("at an auto-pass, reads the named player's window though the next turn's state came first", async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);
    const view = await renderAppHook(() => useOnlineTable(), { user: { id: 'u1', username: 'Ana' }, online: true, connected: true });
    await view.socket().deliver('game:state', state(1, 10_000, 3), () => {});
    now.mockReturnValue(3_600);
    await view.socket().deliver('game:state', state(0, 40_000, 30), () => {});
    await view.socket().deliver('game:notification', {
      type: 'afk',
      code: 'PLAYER_AFK_AUTO_PASS',
      message: 'Besi is inactive — passed automatically',
      params: { username: 'Besi' },
    });
    expect(rows).toEqual([expect.objectContaining({ k: 'turnLag', ms: 400 })]);
    now.mockRestore();
    await view.unmount();
  });
});
