import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { bootFeedback, haptics, sounds } from './helpers/feedback';
import { GameTable } from '@/components/GameTable';
import { cardSpokenName } from '@/lib/cardNames';
import { BOT_THINK_MS, turnSchedule } from '@/lib/game/turnSchedule';
import { t } from '@/lib/i18n';
import type { OwnLink } from '@/lib/ownLink';
import type { Card, Combination, GameState, LastMove, Player } from '@/lib/game/gameEngine';
import { aThreePlayed } from '../support/game';
import { activate } from './tapHelpers';

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};

const card = (rank: Card['rank'], suit: Card['suit']): Card => ({ id: `${rank}_${suit}`, rank, suit, isJoker: false });
const HAND = [card('7', 'hearts'), card('9', 'clubs')];
const single = (c: Card): Combination => ({ type: 'single', cards: [c], strength: 9 });
const seat = (id: string, name: string): Player => ({ id, name, hand: HAND, type: 'human' });

const state = (over: Partial<GameState>): GameState => ({
  players: [seat('player_0', 'Ana'), seat('player_1', 'Besi')],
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
  ...over,
});

const tableOf = (gameState: GameState, onPass: React.ComponentProps<typeof GameTable>['onPass'], over: { passHeld?: boolean; ownLink?: OwnLink } = {}) => (
    <SafeAreaProvider initialMetrics={METRICS}>
      <GameTable
        gameState={gameState}
        viewerSeat={0}
        onPlay={() => {}}
        onPass={onPass}
        onQuit={() => {}}
        onExchangeGive={() => {}}
        {...over}
      />
    </SafeAreaProvider>
);
const mount = (gameState: GameState, onPass: () => void) => render(tableOf(gameState, onPass));

const hidden = { includeHiddenElements: true };

describe('tapping PASSA when the viewer must lead', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('refuses with the reject haptic, sound and the lead hint, without passing', async () => {
    const onPass = jest.fn<() => void>();
    const r = await mount(state({}), onPass);

    await act(async () => {
      fireEvent.press(screen.getByTestId('btn-passa', { includeHiddenElements: true }));
    });

    expect(onPass).not.toHaveBeenCalled();
    expect(haptics()).toContain('rigid');
    expect(sounds().filter((s) => s === 'reject')).toHaveLength(1);
    expect(
      within(screen.getByTestId('notice-rejectFloat', hidden)).getByText(t('gameTable.passLeadHint'), hidden)
    ).toBeTruthy();

    await r.unmount();
  });

  it('stays operable to assistive tech and says why in its name', async () => {
    const r = await mount(state({}), jest.fn());

    const props = screen.getByTestId('btn-passa', { includeHiddenElements: true }).props;
    expect(props.accessibilityState?.disabled).toBe(false);
    expect(props.accessibilityLabel).toBe(t('gameTable.passA11yLead'));

    await r.unmount();
  });

  it('stays inert off the viewer’s turn', async () => {
    const onPass = jest.fn<() => void>();
    const r = await mount(state({ currentTurnIndex: 1 }), onPass);

    await act(async () => {
      fireEvent.press(screen.getByTestId('btn-passa', { includeHiddenElements: true }));
    });

    expect(onPass).not.toHaveBeenCalled();
    expect(sounds().filter((s) => s === 'reject')).toHaveLength(0);
    expect(screen.queryByTestId('notice-rejectFloat', hidden)).toBeNull();
    expect(screen.getByTestId('btn-passa', { includeHiddenElements: true }).props.accessibilityState?.disabled).toBe(true);

    await r.unmount();
  });

  it('still passes when passing is allowed', async () => {
    const onPass = jest.fn<() => void>();
    const r = await mount(state({ lastPlayedCombination: single(card('K', 'hearts')), lastPlayedBy: 1 }), onPass);

    await act(async () => {
      fireEvent.press(screen.getByTestId('btn-passa', { includeHiddenElements: true }));
    });

    expect(onPass).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('notice-rejectFloat', hidden)).toBeNull();

    await r.unmount();
  });
});

describe('a pass that stands until the trick ends', () => {
  const PLAYERS = [seat('player_0', 'Ana'), seat('player_1', 'Besi'), seat('player_2', 'Cimi')];
  const trick = (currentTurnIndex: number, lastMove: LastMove) =>
    state({ players: PLAYERS, currentTurnIndex, lastPlayedCombination: single(card('8', 'hearts')), lastPlayedBy: 2, lastMove });
  /** Seat 2 has played an eight, seat 1 answers it, and then the viewer. */
  const THEIRS = trick(1, { seq: 5, kind: 'play', seat: 2 });
  const MINE = trick(0, { seq: 6, kind: 'pass', seat: 1, closedTrick: false });

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const key = () => screen.getByTestId('btn-passa', hidden);
  const pressed = () => key().props.accessibilityState?.selected;
  const pressPassa = () => act(async () => void fireEvent.press(key()));
  const wait = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

  it('is armed off the turn, says so, and passes the turn it meets once, a beat after it came', async () => {
    const onPass = jest.fn<(turn?: LastMove) => void>();
    const r = await render(tableOf(THEIRS, onPass));
    expect(key().props.accessibilityLabel).toBe(t('gameTable.passA11yStand'));

    await pressPassa();
    expect(pressed()).toBe(true);
    expect(key().props.accessibilityLabel).toBe(t('gameTable.passA11yStanding'));
    await wait(2 * BOT_THINK_MS);
    expect(onPass).not.toHaveBeenCalled();

    await r.rerender(tableOf(MINE, onPass));
    await wait(BOT_THINK_MS - 1);
    expect(onPass).not.toHaveBeenCalled();
    await wait(1);
    expect(onPass.mock.calls).toEqual([[MINE.lastMove]]);

    await r.rerender(tableOf({ ...MINE }, onPass));
    await wait(3 * BOT_THINK_MS);
    expect(onPass).toHaveBeenCalledTimes(1);
    await r.unmount();
  });

  it('says on the key how long it stands, offered and armed, to a hand that could answer too', async () => {
    const r = await render(tableOf({ ...THEIRS, lastPlayedCombination: { ...single(card('4', 'hearts')), strength: 1 } }, () => {}));
    const words = () => within(key()).queryByText(t('gameTable.passStands'), hidden);
    expect(pressed()).toBe(false);
    expect(words()).toBeTruthy();
    await pressPassa();
    expect(pressed()).toBe(true);
    expect(words()).toBeTruthy();
    await r.unmount();
  });

  it('leaves the word on a bomb its time, as a bot does', async () => {
    const bomb: Combination = { type: 'bomb', cards: (['hearts', 'clubs', 'spades', 'diamonds'] as const).map((suit) => card('9', suit)), strength: 9 };
    const onPass = jest.fn<() => void>();
    const r = await render(tableOf(THEIRS, onPass));
    await pressPassa();
    const bombed: GameState = { ...MINE, lastPlayedCombination: bomb, lastPlayedBy: 1, lastMove: { seq: 6, kind: 'play', seat: 1 } };
    await r.rerender(tableOf(bombed, onPass));
    const slot = turnSchedule(bombed, 'online', () => true);
    expect(slot?.thinkMs).toBeGreaterThan(BOT_THINK_MS);
    await wait((slot?.thinkMs ?? 0) - 1);
    expect(onPass).not.toHaveBeenCalled();
    await wait(1);
    expect(onPass).toHaveBeenCalledTimes(1);
    await r.unmount();
  });

  it.each<[string, () => Promise<void>, { ownLink?: OwnLink }]>([
    ['a card chosen', () => act(() => activate(screen.getByLabelText(cardSpokenName(HAND[0], t), hidden))), {}],
    ['a hand on the cards in its turn', () => act(async () => void fireEvent(screen.getByTestId('hand-slot', hidden), 'startShouldSetResponderCapture')), {}],
    ['the connection dropping', async () => {}, { ownLink: 'dropped' }],
  ])('is lifted by %s, and the turn is the viewer\u2019s own again', async (_, lift, over) => {
    const onPass = jest.fn<() => void>();
    const r = await render(tableOf(THEIRS, onPass));
    await pressPassa();
    await r.rerender(tableOf(MINE, onPass));
    await wait(BOT_THINK_MS / 2);
    const said = () => screen.getByTestId('table-status', hidden).props.accessibilityLabel;
    expect(said()).not.toContain(t('gameTable.a11yYourTurn'));

    await lift();
    await r.rerender(tableOf(MINE, onPass, over));
    await r.rerender(tableOf(MINE, onPass));
    expect(said()).toContain(t('gameTable.a11yYourTurn'));
    await wait(3 * BOT_THINK_MS);
    expect(pressed()).toBeFalsy();
    expect(onPass).not.toHaveBeenCalled();
    await r.unmount();
  });

  it('passes at once, and once, at a press on the turn, and stands until a press off it', async () => {
    const onPass = jest.fn<() => void>();
    const r = await render(tableOf(THEIRS, onPass));
    await pressPassa();
    await r.rerender(tableOf(MINE, onPass));
    expect(key().props.accessibilityLabel).toBe(t('gameTable.passA11yStandingNow'));
    await wait(500);
    await pressPassa();
    await pressPassa();
    expect(onPass.mock.calls).toEqual([[MINE.lastMove]]);
    await wait(3 * BOT_THINK_MS);
    expect(onPass).toHaveBeenCalledTimes(1);

    await pressPassa();
    await r.rerender(tableOf(trick(2, { seq: 7, kind: 'pass', seat: 0, closedTrick: false }), onPass));
    await pressPassa();
    expect(pressed()).toBe(true);
    expect(key().props.accessibilityLabel).toBe(t('gameTable.passA11yStanding'));
    await wait(500);
    await pressPassa();
    await pressPassa();
    expect(pressed()).toBe(false);
    await r.unmount();
  });

  it('is lifted, not used, by a press on its way as the turn came, and by that press doubled', async () => {
    const onPass = jest.fn<() => void>();
    const r = await render(tableOf(THEIRS, onPass));
    await pressPassa();
    await wait(500);
    await r.rerender(tableOf(MINE, onPass));
    await wait(50);
    await pressPassa();
    await pressPassa();
    expect(pressed()).toBeFalsy();
    await wait(3 * BOT_THINK_MS);
    expect(onPass).not.toHaveBeenCalled();

    await pressPassa();
    expect(onPass).toHaveBeenCalledTimes(1);
    await r.unmount();
  });

  it('is not lifted by a press that comes just after it passed by itself', async () => {
    const onPass = jest.fn<() => void>();
    const r = await render(tableOf(THEIRS, onPass));
    await pressPassa();
    await r.rerender(tableOf(MINE, onPass));
    await wait(BOT_THINK_MS);
    expect(onPass).toHaveBeenCalledTimes(1);
    await r.rerender(tableOf(trick(2, { seq: 7, kind: 'pass', seat: 0, closedTrick: false }), onPass));
    await wait(50);
    await pressPassa();
    expect(pressed()).toBe(true);
    await r.unmount();
  });

  it('waits while the table is held, with what was left of its beat', async () => {
    const onPass = jest.fn<() => void>();
    const r = await render(tableOf(THEIRS, onPass));
    await pressPassa();
    await r.rerender(tableOf(MINE, onPass));
    await wait(BOT_THINK_MS - 100);

    await r.rerender(tableOf(MINE, onPass, { passHeld: true }));
    await wait(3 * BOT_THINK_MS);
    expect(onPass).not.toHaveBeenCalled();

    await r.rerender(tableOf(MINE, onPass));
    await wait(100);
    expect(onPass).toHaveBeenCalledTimes(1);
    await r.unmount();
  });

  it('is lifted by the pass it made being refused, and the turn is called', async () => {
    const r = await render(tableOf(THEIRS, async () => false));
    await pressPassa();
    await r.rerender(tableOf(MINE, async () => false));
    await wait(BOT_THINK_MS - 1);
    expect(pressed()).toBe(true);
    await wait(1);
    expect(pressed()).toBeFalsy();
    expect(screen.getByTestId('table-status', hidden).props.accessibilityLabel).toContain(t('gameTable.a11yYourTurn'));
    await r.unmount();
  });

  it('is not armed by the second tap of a pass made on the turn', async () => {
    const onPass = jest.fn<() => void>();
    const r = await render(tableOf(MINE, onPass));
    await pressPassa();
    await r.rerender(tableOf(trick(2, { seq: 7, kind: 'pass', seat: 0, closedTrick: false }), onPass));
    await pressPassa();
    expect(pressed()).toBe(false);

    await wait(500);
    await pressPassa();
    expect(pressed()).toBe(true);
    await r.unmount();
  });
});
