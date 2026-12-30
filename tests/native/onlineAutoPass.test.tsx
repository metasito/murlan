import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act } from '@testing-library/react-native';
import { bannerLog } from './harness/bannerLog';
import { renderAppHook } from './harness/renderApp';
import { nextSeq } from './harness/wire';

import { t } from '@/lib/i18n';
import type { GameState } from '@/lib/game/gameEngine';
import type { WireGameState } from '@/shared/protocol';
import { useStandingPass } from '@/components/table/useStandingPass';
import { NO_SELECTION } from '@/components/table/selection';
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

describe('a pass that stands until the trick ends, over states that come together', () => {
  afterEach(() => void jest.useRealTimers());

  const HAND = [{ id: '4_spades', rank: '4' as const, suit: 'spades' as const, isJoker: false }];
  const JOKER = { type: 'single' as const, cards: [{ id: 'joker_bw', suit: null, rank: 'joker_bw' as const, isJoker: true }], strength: 15 };
  const NINE = { type: 'single' as const, cards: [{ id: '9_clubs', rank: '9' as const, suit: 'clubs' as const, isJoker: false }], strength: 9 };
  const PLAYERS = ['Ana', 'Besi', 'Cimi', 'Drin'].map((name, i) => ({ id: `player_${i}`, name, hand: i === 0 ? HAND : [], type: 'human' as const, handCount: 5, vacated: false }));
  const played = (seq: number, seat: number, currentTurnIndex: number, over: Partial<WireGameState> = {}): WireGameState =>
    ({ ...DEALT, players: PLAYERS, lastPlayedCombination: NINE, lastPlayedBy: seat, currentTurnIndex, lastMove: { seq, kind: 'play', seat }, ...over }) as WireGameState;
  const passed = (seq: number, seat: number, currentTurnIndex: number, over: Partial<WireGameState> = {}) =>
    played(seq, 1, currentTurnIndex, { lastMove: { seq, kind: 'pass', seat, closedTrick: false }, ...over });
  const store = { get: () => NO_SELECTION, set: () => {}, subscribe: () => () => {} };

  const armedAt = async () => {
    jest.useFakeTimers();
    const onPass = jest.fn<() => void>();
    const view = await renderAppHook(
      () => {
        const { gameState, trickId } = useOnlineTable();
        const pass = useStandingPass({ table: gameState ?? DEALT, trickId, seat: 0, held: false, selection: store as never, onPass });
        return { ...pass, seq: gameState?.lastMove.seq };
      },
      { user: { id: 'u1', username: 'Ana' }, online: true, connected: true }
    );
    const deliver = async (...states: WireGameState[]) => {
      const socket = view.socket();
      await act(async () => {
        for (const state of states) void socket.deliver('game:state', { ...state, seq: nextSeq() }, () => {});
      });
    };
    await deliver(played(5, 1, 2));
    await act(async () => void view.result.current.press());
    expect(view.result.current.armed).toBe(true);
    return { view, deliver, onPass };
  };

  it.each([
    ['two passes', [passed(6, 2, 3), passed(7, 3, 0)]],
    ['a lone joker and the pass after it', [played(6, 2, 3, { lastPlayedCombination: JOKER as never }), passed(7, 3, 0, { lastPlayedCombination: JOKER as never, lastPlayedBy: 2 })]],
  ])('stands through %s in one burst, and passes the turn they bring', async (_, states) => {
    const { view, deliver, onPass } = await armedAt();
    await deliver(...states);
    expect(view.result.current).toMatchObject({ armed: true, seq: 7 });
    await act(async () => jest.advanceTimersByTime(5_000));
    expect(onPass).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('ends where a state never came, and where the burst closed the trick and opened another', async () => {
    const missed = await armedAt();
    await missed.deliver(passed(7, 3, 0));
    expect(missed.view.result.current.armed).toBe(false);
    await missed.view.unmount();

    const closed = await armedAt();
    await closed.deliver(passed(6, 0, 1, { lastPlayedCombination: null, lastPlayedBy: -1 }), played(7, 1, 0));
    expect(closed.view.result.current.armed).toBe(false);
    expect(closed.onPass).not.toHaveBeenCalled();
    await closed.view.unmount();
  });
});
