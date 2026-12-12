// A reclaimed seat is told what the bot did with it while the player was away (#2190).
import { describe, it, expect } from '@jest/globals';
import { renderAppHook } from './harness/renderApp';
import { room } from './harness/wire';
import type { FakeSocket } from './mocks/socketIo';

import type { AwaySummary, WireGameState } from '@/shared/protocol';
import { useOnlineGame } from './onlineSurface';
import { useBanner } from '@/context/NotificationContext';
import { aThreePlayed } from '../support/game';

const ROOM = room({
  roomId: 'R1',
  code: 'R1',
  status: 'in_progress',
  maxPlayers: 2,
  players: [
    { seatIndex: 0, userId: 'u1', username: 'Ana' },
    { seatIndex: 1, userId: 'u2', username: 'Besi' },
  ],
});

const TABLE: WireGameState = {
  players: [
    { id: 'player_0', name: 'Ana', hand: [], type: 'human', handCount: 0, vacated: false },
    { id: 'player_1', name: 'Besi', hand: [], type: 'human', handCount: 0, vacated: false },
  ],
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: 'deal' },
  turn: '0',
  viewerSeatIndex: 0,
  turnRemainingMs: 30_000,
};

const bannerAfter = async (summary: AwaySummary) => {
  const view = await renderAppHook(() => ({ game: useOnlineGame(), banner: useBanner().notification }), {
    user: { id: 'u1', username: 'Ana' },
    online: true,
    connected: true,
  });
  const live: FakeSocket = view.socket();
  await live.deliver('room:state', ROOM);
  await live.deliver('game:state', TABLE, () => {});
  await live.deliver('game:away_summary', summary);
  const banner = view.result.current.banner;
  await view.unmount();
  return banner;
};

describe('the summary of a seat reclaimed from a bot', () => {
  it('names the rounds decided and the points scored, and nothing that did not change', async () => {
    const banner = await bannerAfter({ rounds: 1, points: 3, cards: 0 });
    expect(banner).toMatchObject({ title: 'While you were away', message: 'Match points: +3 · 1 round played this match' });
  });

  it('names the cards the bot played from the hand handed back', async () => {
    const banner = await bannerAfter({ rounds: 0, points: 0, cards: 1 });
    expect(banner?.message).toBe('The bot played 1 card this round');
  });

  it('puts every change in one line, in plural where it counts more than one', async () => {
    const banner = await bannerAfter({ rounds: 2, points: 1, cards: 5 });
    expect(banner?.message).toBe('Match points: +1 · The bot played 5 cards this round · 2 rounds played this match');
  });
});
