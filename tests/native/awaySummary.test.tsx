// A reclaimed seat is told what the bot did with it while the player was away (#2190), under the
// table's pile while the table is in view, never over the seat across (#2283).
import { describe, it, expect } from '@jest/globals';
import { renderAppHook } from './harness/renderApp';
import { room } from './harness/wire';
import type { FakeSocket } from './mocks/socketIo';

import type { AwaySummary, WireGameState } from '@/shared/protocol';
import { useOnlineGame } from './onlineSurface';
import { noticeSurface, useBanner, useTableNotice, type NotificationData } from '@/context/NotificationContext';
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
  roomId: 'R1', epoch: 1, seq: 1,
  turn: '0',
  viewerSeatIndex: 0,
  turnRemainingMs: 30_000,
};

/** Where the summary lands, with a table in view or none. */
const summaryAfter = async (summary: AwaySummary, tableInView = false) => {
  const view = await renderAppHook(
    () => ({ game: useOnlineGame(), banner: useBanner().notification, table: useTableNotice(tableInView).notice }),
    { user: { id: 'u1', username: 'Ana' }, online: true, connected: true }
  );
  const live: FakeSocket = view.socket();
  await live.deliver('room:state', ROOM);
  await live.deliver('game:state', TABLE, () => {});
  await live.deliver('game:away_summary', summary);
  const { banner, table } = view.result.current;
  await view.unmount();
  return { banner, table };
};

describe('the summary of a seat reclaimed from a bot', () => {
  it('names the rounds decided and the points scored, and nothing that did not change', async () => {
    const { banner } = await summaryAfter({ rounds: 1, points: 3, cards: 0 });
    expect(banner).toMatchObject({ title: 'While you were away', message: 'Points +3 · 1 round played' });
  });

  it('names the cards the bot played from the hand handed back', async () => {
    const { banner } = await summaryAfter({ rounds: 0, points: 0, cards: 1 });
    expect(banner?.message).toBe('Bot played 1 card');
  });

  it('puts every change in one line, in plural where it counts more than one', async () => {
    const { banner } = await summaryAfter({ rounds: 2, points: 1, cards: 5 });
    expect(banner?.message).toBe('Points +1 · Bot played 5 cards · 2 rounds played');
  });

  it('is the table’s to say while the table is in view, and raises no banner over it', async () => {
    const { banner, table } = await summaryAfter({ rounds: 2, points: 1, cards: 5 }, true);
    expect(banner).toBeNull();
    expect(table).toMatchObject({ title: 'While you were away', message: 'Points +1 · Bot played 5 cards · 2 rounds played' });
  });
});

describe('which surface says a notification', () => {
  const notice = (n: Partial<NotificationData>): NotificationData => ({ type: 'game_info', title: 't', message: 'm', ...n });

  it('gives the table its own news while it is in view, and the banner otherwise', () => {
    for (const type of ['game_info', 'game_error', 'afk', 'connection'] as const) {
      expect(noticeSurface(notice({ type }), true)).toBe('table');
      expect(noticeSurface(notice({ type }), false)).toBe('banner');
    }
  });

  it('keeps on the banner what is social, sticky or carries an action, which only the banner can take a tap for', () => {
    for (const type of ['friend_request', 'friend_accepted', 'game_invite'] as const) {
      expect(noticeSurface(notice({ type }), true)).toBe('banner');
    }
    expect(noticeSurface(notice({ type: 'game_error', sticky: true }), true)).toBe('banner');
    expect(noticeSurface(notice({ type: 'game_info', onPress: () => {} }), true)).toBe('banner');
  });
});
