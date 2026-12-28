// tests/native/roundEndsOnTable.test.tsx — offline, a round ends on the table and the next one
// is dealt from the landing that ended it.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { GameState } from '@/lib/game/gameEngine';
import type { CountdownClock } from '@/components/table/countdown';
import { RoundEnding } from '@/lib/tokens';
import { roundResultDealMs } from '@/lib/timeline/roundEnding';
import { setMotionPreference } from '@/lib/accessibility';
import { aThreePlayed, state } from '../support/game';
import { useGameTable } from '@/context/GameContext';
import { offlineSave, renderAppHook } from './harness/renderApp';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), dismissTo: jest.fn(), push: jest.fn(), back: jest.fn() },
}));

type TableProps = {
  onRoundLanded?: (landsAt: number) => void;
  onMenuOpen?: (open: boolean) => void;
  onQuit?: () => void;
  roundResult?: { onContinue: () => void; clock?: CountdownClock };
  onPlayOutThrow?: (inAir: boolean) => void;
  onPlay?: (cardIds: string[]) => void;
};
const mockTable: { props: TableProps } = { props: {} };

const mockOver: GameState = state({
  players: [
    { id: 'player_0', name: 'Ana', hand: [], type: 'human' },
    { id: 'player_1', name: 'Luan', hand: [], type: 'bot' },
  ],
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: true,
  finishingOrder: ['player_0', 'player_1'],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: 'deal' },
});

jest.mock('@/components/GameTable', () => {
  const react = require('react') as typeof import('react');
  const rn = require('react-native') as typeof import('react-native');
  return {
    GameTable: (props: TableProps) => {
      mockTable.props = props;
      return react.createElement(rn.View, { testID: 'table' });
    },
  };
});

import GameScreen from '@/app/game';

const LONG_AFTER = 20_000;
const HELD_UNTIL = roundResultDealMs(false);

/** One card left in Ana's hand, hers to lead: playing it ends the round, and in a single match the match. */
const LAST_CARD: GameState = state({
  ...mockOver,
  players: [
    { id: 'player_0', name: 'Ana', hand: [{ id: '3_spades', rank: '3', suit: 'spades', isJoker: false }], type: 'human' },
    { id: 'player_1', name: 'Luan', hand: [{ id: '4_spades', rank: '4', suit: 'spades', isJoker: false }], type: 'bot' },
  ],
  roundOver: false,
  finishingOrder: [],
});

let seen: (GameState | null)[] = [];
const useRecordedTable = () => {
  const { gameState } = useGameTable();
  if (seen.at(-1) !== gameState) seen.push(gameState);
  return gameState;
};
/** Rounds dealt since the screen mounted: each one takes a finished table back to a live one. */
const deals = () => seen.filter((s, i) => i > 0 && s && !s.roundOver && seen[i - 1]?.roundOver).length;

const mount = async (save = offlineSave(mockOver, { length: 'match' })) => {
  seen = [];
  return renderAppHook(useRecordedTable, {
    offline: save,
    wrap: (probe) => (
      <>
        {probe}
        <GameScreen />
      </>
    ),
  });
};

describe('the end of a round, offline', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockTable.props = {};
  });
  afterEach(() => {
    jest.useRealTimers();
    setMotionPreference('system');
  });

  it('holds the result until the hold has run from the pill opening, deals once, and never changes route', async () => {
    const view = await mount();
    expect(mockTable.props.roundResult).toBeDefined();
    await act(async () => {
      jest.advanceTimersByTime(LONG_AFTER);
    });
    expect(router.dismissTo).not.toHaveBeenCalled();
    expect(deals()).toBe(0);

    await act(async () => mockTable.props.onRoundLanded?.(performance.now()));
    await act(async () => {
      jest.advanceTimersByTime(HELD_UNTIL - 1);
    });
    expect(deals()).toBe(0);
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(deals()).toBe(1);
    await act(async () => {
      jest.advanceTimersByTime(LONG_AFTER);
    });
    expect(deals()).toBe(1);
    expect(router.dismissTo).not.toHaveBeenCalled();
    await view.unmount();
  });

  it('a landing reported late still deals at its own onset', async () => {
    const view = await mount();
    const landedAt = performance.now();
    await act(async () => {
      jest.advanceTimersByTime(1_000);
    });
    await act(async () => mockTable.props.onRoundLanded?.(landedAt));
    await act(async () => {
      jest.advanceTimersByTime(HELD_UNTIL - 1_000);
    });
    expect(deals()).toBe(1);
    await view.unmount();
  });

  it('a landing reported after its onset, by an app that was suspended, deals at once, and not under the menu', async () => {
    const view = await mount();
    const landedAt = performance.now();
    await act(async () => void jest.advanceTimersByTime(HELD_UNTIL + LONG_AFTER));
    await act(async () => mockTable.props.onMenuOpen?.(true));
    await act(async () => mockTable.props.onRoundLanded?.(landedAt));
    await act(async () => void jest.advanceTimersByTime(LONG_AFTER));
    expect(deals()).toBe(0);
    await act(async () => mockTable.props.onMenuOpen?.(false));
    await act(async () => void jest.advanceTimersByTime(1));
    expect(deals()).toBe(1);
    await view.unmount();
  });

  it.each([
    ['the menu', () => mockTable.props.onMenuOpen?.(true)],
    ['the question whether to leave', () => mockTable.props.onQuit?.()],
  ])('%s holds the next deal and its clock', async (_what, open) => {
    const view = await mount();
    await act(async () => mockTable.props.onRoundLanded?.(performance.now()));
    await act(async () => void jest.advanceTimersByTime(2_000));
    expect(mockTable.props.roundResult?.clock?.counting).toBe(true);
    await act(async () => open());
    await act(async () => void jest.advanceTimersByTime(LONG_AFTER));
    expect(mockTable.props.roundResult?.clock?.counting).toBe(false);
    expect(mockTable.props.roundResult?.clock?.elapsedMs()).toBe(2_000);
    expect(deals()).toBe(0);
    await view.unmount();
  });

  it('a closed menu gives the next deal back the time that was left', async () => {
    const view = await mount();
    await act(async () => mockTable.props.onRoundLanded?.(performance.now()));
    await act(async () => void jest.advanceTimersByTime(2_000));
    await act(async () => mockTable.props.onMenuOpen?.(true));
    await act(async () => void jest.advanceTimersByTime(LONG_AFTER));
    await act(async () => mockTable.props.onMenuOpen?.(false));
    await act(async () => void jest.advanceTimersByTime(HELD_UNTIL - 2_001));
    expect(deals()).toBe(0);
    await act(async () => void jest.advanceTimersByTime(1));
    expect(deals()).toBe(1);
    await view.unmount();
  });

  it('a tap once the round has landed deals at once, and the ceiling deals nothing more', async () => {
    const view = await mount();
    await act(async () => mockTable.props.onRoundLanded?.(performance.now()));
    await act(async () => {
      jest.advanceTimersByTime(RoundEnding.close);
    });
    expect(deals()).toBe(0);
    await act(async () => mockTable.props.roundResult?.onContinue());
    expect(deals()).toBe(1);
    await act(async () => {
      jest.advanceTimersByTime(LONG_AFTER);
    });
    expect(deals()).toBe(1);
    await view.unmount();
  });

  it("the bots' quick pace lasts to the round's end, and the next deal is played at the ordinary one", async () => {
    const view = await mount();
    expect(mockTable.props.onPlayOutThrow).toBeDefined();
    await act(async () => mockTable.props.onRoundLanded?.(performance.now()));
    await act(async () => mockTable.props.roundResult?.onContinue());
    expect(deals()).toBe(1);
    expect(mockTable.props.onPlayOutThrow).toBeUndefined();
    await view.unmount();
  });

  it('under reduced motion the result is open at the landing, so the hold runs from there', async () => {
    const view = await mount();
    await act(async () => setMotionPreference('on'));
    await act(async () => mockTable.props.onRoundLanded?.(performance.now()));
    await act(async () => {
      jest.advanceTimersByTime(roundResultDealMs(true) - 1);
    });
    expect(deals()).toBe(0);
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(deals()).toBe(1);
    await view.unmount();
  });

  it('a tap before the round has landed is not a continue', async () => {
    const view = await mount();
    await act(async () => mockTable.props.roundResult?.onContinue());
    await act(async () => {
      jest.advanceTimersByTime(LONG_AFTER);
    });
    expect(deals()).toBe(0);
    await view.unmount();
  });

  it('leaving before the deal cancels it', async () => {
    const view = await mount();
    await act(async () => mockTable.props.onRoundLanded?.(performance.now()));
    await view.unmount();
    jest.advanceTimersByTime(LONG_AFTER);
    expect(deals()).toBe(0);
  });

  it('a match ends on the table too, and the table is not asked to deal', async () => {
    const view = await mount(offlineSave(LAST_CARD, { length: 'single' }));
    await act(async () => void mockTable.props.onPlay?.(['3_spades']));
    expect(view.result.current?.roundOver).toBe(true);
    expect(mockTable.props.onRoundLanded).toBeUndefined();
    expect(mockTable.props.roundResult).toBeUndefined();
    await act(async () => {
      jest.advanceTimersByTime(LONG_AFTER);
    });
    expect(router.dismissTo).not.toHaveBeenCalled();
    expect(deals()).toBe(0);
    await view.unmount();
  });
});
