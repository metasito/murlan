import { describe, it, expect, beforeEach } from '@jest/globals';
import React from 'react';
import { act } from '@testing-library/react-native';
import { bannerLog } from './harness/bannerLog';
import { renderAppHook } from './harness/renderApp';
import { nextSeq } from './harness/wire';

import { t } from '@/lib/i18n';
import type { GameState } from '@/lib/game/gameEngine';
import type { WireGameState } from '@/shared/protocol';
import { useOnlineTable } from '@/context/onlineGameHooks';
import { aThreePlayed } from '../support/game';

const { shown, BannerLog } = bannerLog();

/** The name the server reads for its notice is the dealt seat's, `gameState.players[seat].name`. */
const DEALT: WireGameState = {
  players: [
    { id: 'player_0', name: 'Ana', hand: [], type: 'human', handCount: 0, vacated: false },
    { id: 'player_1', name: 'Besi', hand: [], type: 'human', handCount: 0, vacated: false },
  ],
  currentTurnIndex: 1,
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

const afk = (username: string, code = 'PLAYER_AFK_AUTO_PASS') => ({
  type: 'afk',
  code,
  message: `${username} is inactive — passed automatically`,
  params: { username },
});

describe('the server auto-passing', () => {
  beforeEach(() => {
    shown.length = 0;
  });

  const mount = async () => {
    const view = await renderAppHook(() => useOnlineTable(), {
      user: { id: 'u1', username: 'Ana' },
      online: true,
      connected: true,
      wrap: (hook) => (
        <>
          <BannerLog />
          {hook}
        </>
      ),
    });
    await view.socket().deliver('game:state', { ...DEALT, seq: nextSeq() }, () => {});
    return view;
  };

  it('the viewer: the table slice counts it for the pass float, and no banner goes up', async () => {
    const view = await mount();
    const before = view.result.current.autoPassed;
    await view.socket().deliver('game:notification', afk('Ana'));
    expect(view.result.current.autoPassed).toBe((before ?? 0) + 1);
    expect(shown).toEqual([]);
    await view.unmount();
  });

  it.each([
    ['taken', { ok: true }, true],
    ['refused', { ok: false, code: 'RATE_LIMITED' }, false],
  ])('a pass says whether it was %s', async (_, reply, taken) => {
    const view = await mount();
    const answer = view.result.current.pass();
    await act(async () => view.socket().acks.at(-1)!.answer(reply));
    expect(await answer).toBe(taken);
    await view.unmount();
  });

  it('another seat, or an exchange made for the viewer: the banner as before, and no float', async () => {
    const view = await mount();
    const before = view.result.current.autoPassed;
    await view.socket().deliver('game:notification', afk('Besi'));
    await view.socket().deliver('game:notification', afk('Ana', 'PLAYER_AFK_AUTO_EXCHANGE'));
    expect(view.result.current.autoPassed).toBe(before);
    expect(shown).toHaveLength(2);
    expect(shown.map(({ message }) => message)).toEqual([t('server.PLAYER_AFK_AUTO_PASS', { username: 'Besi' }), t('game.autoExchangedYou')]);
    await view.unmount();
  });

  it('another seat: the words name what was done for it, a card played, a pass or an exchange', async () => {
    const view = await mount();
    const said = async (lastMove: GameState['lastMove'], code?: string) => {
      shown.length = 0;
      await view.socket().deliver('game:state', { ...DEALT, lastMove, seq: nextSeq() }, () => {});
      await view.socket().deliver('game:notification', afk('Besi', code));
      return shown.map(({ title, message }) => [title, message]);
    };
    expect(await said({ seq: 1, kind: 'play', seat: 1 })).toEqual([[t('game.autoPlayTitle'), t('game.autoPlayed', { username: 'Besi' })]]);
    expect(await said({ seq: 2, kind: 'pass', seat: 1, closedTrick: false })).toEqual([[t('game.autoPassTitle'), t('server.PLAYER_AFK_AUTO_PASS', { username: 'Besi' })]]);
    expect(await said({ seq: 3, kind: 'play', seat: 0 })).toEqual([[t('game.autoPassTitle'), t('server.PLAYER_AFK_AUTO_PASS', { username: 'Besi' })]]);
    expect(await said({ seq: 4, kind: 'giveback', seat: 1 }, 'PLAYER_AFK_AUTO_EXCHANGE')).toEqual([[t('exchange.chipTitle'), t('server.PLAYER_AFK_AUTO_EXCHANGE', { username: 'Besi' })]]);
    await view.unmount();
  });
});
