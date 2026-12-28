// tests/native/passAndPlayHandoff.test.tsx — several humans at one device: a cover between their
// turns, so nobody sees a hand that is not theirs.
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';
import { activate } from './tapHelpers';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { buildCombination, type Card, type GameState } from '@/lib/game/gameEngine';
import { useGameTable } from '@/context/GameContext';
import { aThreePlayed, state } from '../support/game';
import { setStoredMotion, setWindow } from './harness/env';
import { offlineSave, renderAppHook } from './harness/renderApp';

const mockHome = jest.fn();
jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn(), dismissTo: (to: string) => mockHome(to) },
}));

const card = (id: string, rank: Card['rank']): Card => {
  const suit = (['spades', 'hearts', 'clubs'] as const)[Number(id[1])]!;
  return { id: `${rank}_${suit}`, rank, suit, isJoker: false };
};
const SEAT0_LEAD = card('s0-7', '7');
const SEAT0_REST = card('s0-4', '4');
const SEAT1_CARD = card('s1-9', '9');

/** Two humans at one device; seat 0 leads a fresh round. */
const LEADING: GameState = state({
  players: [
    { id: 'player_0', name: 'Ana', hand: [SEAT0_LEAD, SEAT0_REST], type: 'human' },
    { id: 'player_1', name: 'Besi', hand: [SEAT1_CARD, card('s1-5', '5')], type: 'human' },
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
});

import GameScreen from '@/app/game';
import { offlineTurnSeconds } from '@/lib/game/turnSchedule';
import { cardSpokenName } from '@/lib/cardNames';
import { t, tn } from '@/lib/i18n';
import { Motion } from '@/lib/theme';
import { handTurnMs } from '@/components/table/dealPose';

const HUMAN_TURN_SECONDS = offlineTurnSeconds('standard')!;

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};


const cardShown = (c: Card) => screen.queryByLabelText(cardSpokenName(c, t)) !== null;
/** The screen over `table` resumed; `result.current` is the provider's table. */
const mount = (table: GameState) =>
  renderAppHook(useGameTable, {
    offline: offlineSave(table),
    wrap: (probe) => (
      <SafeAreaProvider initialMetrics={METRICS}>
        {probe}
        <GameScreen />
      </SafeAreaProvider>
    ),
  });

const hideAll = { includeHiddenElements: true };
const inHand = (c: Card) => screen.queryByTestId(`hand-card-${c.id}`, hideAll) !== null;
const cover = () => screen.queryByText(t('offlineGame.handOffTitle', { name: 'Ana' })) ?? screen.queryByText(t('offlineGame.handOffTitle', { name: 'Besi' }));
const coverFor = (name: string) => screen.queryByText(t('offlineGame.handOffTitle', { name })) !== null;
const reveal = () => act(async () => { await fireEvent.press(screen.getByTestId('confirm-accept')); });
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
/** The cover has faded off the table. */
const gone = () => wait(Motion.duration.notice + 50);
const clockAt = (left: number) =>
  screen.queryByLabelText(`${t('gameTable.a11yYourTurn')} ${tn('gameTable.a11ySecondsLeft', left)}`) !== null;
const turnOfRound = (table: GameState, seat: number, over: Partial<GameState> = {}): GameState => ({ ...table, currentTurnIndex: seat, ...over });

describe('pass and play', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows nobody a hand until the player on move takes the device, on the first turn too', async () => {
    const view = await mount(LEADING);
    expect(coverFor('Ana')).toBe(true);
    for (const c of [SEAT0_LEAD, SEAT0_REST, SEAT1_CARD]) expect(inHand(c)).toBe(false);

    await reveal();
    await gone();
    expect(cover()).toBeNull();
    expect(cardShown(SEAT0_REST)).toBe(true);
    expect(inHand(SEAT1_CARD)).toBe(false);
    await view.unmount();
  });

  it('deals in the sight of everybody first: whom the device goes to is asked once the cards are down', async () => {
    const view = await mount({ ...LEADING, playedRanks: aThreePlayed().map(() => 0) });
    expect(cover()).toBeNull();
    for (const c of [SEAT0_LEAD, SEAT0_REST, SEAT1_CARD]) expect(inHand(c)).toBe(false);
    for (let i = 0; i < 40 && cover() === null; i++) await wait(100);
    expect(coverFor('Ana')).toBe(true);
    expect(inHand(SEAT0_REST)).toBe(false);
    await reveal();
    expect(cardShown(SEAT0_REST)).toBe(true);
    await view.unmount();
  });

  it('asks as large as the table round it: half as large again on a tablet as on a phone', async () => {
    const drawn = async (width: number, height: number) => {
      await setWindow({ width, height });
      const view = await mount(LEADING);
      const size = (words: string) => StyleSheet.flatten(screen.getByText(words, hideAll).props.style).fontSize;
      const sizes = [size(t('offlineGame.handOffTitle', { name: 'Ana' })), size(t('offlineGame.handOffBody', { name: 'Ana' })), size(t('offlineGame.handOffReveal'))];
      await view.unmount();
      return sizes;
    };
    const tablet = await drawn(1180, 820);
    const phone = await drawn(844, 390);
    expect(tablet).toEqual(phone.map((px) => 1.5 * px));
  });

  it('turns the backs over in the hand of whoever takes the device, and leaves none behind', async () => {
    const view = await mount(LEADING);
    await reveal();
    expect(screen.queryAllByTestId('hand-turning-back', hideAll)).toHaveLength(2);
    await wait(handTurnMs(2) + 100);
    expect(screen.queryAllByTestId('hand-turning-back', hideAll)).toHaveLength(0);
    await view.unmount();
  });

  it('hides both hands between two turns, and starts the clock only once the next player looks', async () => {
    const view = await mount(LEADING);
    await reveal();
    await wait(400);
    await act(async () => {
      await activate(screen.getByLabelText(cardSpokenName(SEAT0_LEAD, t)));
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId('btn-gioca'));
    });
    expect(view.result.current.gameState?.currentTurnIndex).toBe(1);
    expect(inHand(SEAT0_REST)).toBe(false);
    await coverAfter();
    expect(coverFor('Besi')).toBe(true);
    expect(inHand(SEAT0_REST)).toBe(false);
    expect(inHand(SEAT1_CARD)).toBe(false);

    await wait((HUMAN_TURN_SECONDS + 5) * 1000);
    expect(view.result.current.gameState?.lastMove.kind).toBe('play');
    expect(coverFor('Besi')).toBe(true);

    await reveal();
    expect(cardShown(SEAT1_CARD)).toBe(true);
    expect(inHand(SEAT0_REST)).toBe(false);
    expect(screen.getByTestId('btn-passa', { includeHiddenElements: true }).props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
    await wait(100);
    expect(clockAt(HUMAN_TURN_SECONDS)).toBe(true);
    await wait(2000);
    expect(clockAt(HUMAN_TURN_SECONDS - 2)).toBe(true);
    await view.unmount();
  });

  /** How long the cover took to come, in steps of 50 ms. */
  const coverAfter = async () => {
    for (let ms = 0; ms < 5000; ms += 50) {
      if (cover() !== null) return ms;
      expect(inHand(SEAT0_REST) || inHand(SEAT1_CARD)).toBe(false);
      await wait(50);
    }
    return Infinity;
  };

  it('covers the hand at once and asks for the device only when the play has landed and been shown', async () => {
    const view = await mount(LEADING);
    await reveal();
    await act(async () => view.result.current.playCards([SEAT0_LEAD.id]));
    expect(cover()).toBeNull();
    expect(inHand(SEAT0_REST)).toBe(false);
    const single = await coverAfter();
    expect(single).toBeGreaterThan(300);
    expect(single).toBeLessThan(1500);
    await view.unmount();
  });

  const BOMB = (['spades', 'hearts', 'clubs', 'diamonds'] as const).map((suit): Card => ({ id: `J_${suit}`, rank: 'J', suit, isJoker: false }));
  const BOMBING: GameState = { ...LEADING, players: [{ ...LEADING.players[0], hand: [...BOMB, SEAT0_REST] }, LEADING.players[1]] };

  it.each([['motion', false], ['reduced motion', true]])("keeps the device in the thrower's hand until a bomb's word is gone, under %s", async (_, reduced) => {
    await setStoredMotion(reduced ? 'on' : 'off');
    const view = await mount(BOMBING);
    await reveal();
    await act(async () => view.result.current.playCards(BOMB.map(({ id }) => id)));
    expect(cover()).toBeNull();
    const bomb = await coverAfter();
    expect(bomb).toBeGreaterThanOrEqual(Motion.landing.word.end);
    expect(bomb).toBeLessThan(3000);
    expect(coverFor('Besi')).toBe(true);
    await view.unmount();
  });

  it('shows a pass before it asks, and waits for a menu opened meanwhile', async () => {
    const view = await mount(turnOfRound(LEADING, 0, { lastPlayedCombination: buildCombination([card('s2-3', '3')]), lastPlayedBy: 1, lastMove: { seq: 1, kind: 'play', seat: 1 } }));
    expect(coverFor('Ana')).toBe(true);
    await reveal();
    await act(async () => view.result.current.passTurn());
    expect(cover()).toBeNull();
    await act(async () => { await fireEvent.press(screen.getByLabelText(t('gameTable.settingsA11yLabel'))); });
    for (let i = 0; i < 60; i++) await wait(50);
    expect(cover()).toBeNull();
    expect(inHand(SEAT1_CARD)).toBe(false);
    await act(async () => { await fireEvent.press(screen.getByLabelText(t('gameTable.settingsA11yLabel'), hideAll)); });
    expect(coverFor('Besi')).toBe(true);
    await view.unmount();
  });

  it("lands a bot's play before it asks for the next player", async () => {
    const besi: Card = card('s2-J', 'J');
    const view = await mount(turnOfRound(LEADING, 0, {
      players: [
        LEADING.players[0],
        { id: 'player_1', name: 'Besi', hand: [besi, card('s2-6', '6')], type: 'human' },
        { id: 'player_2', name: 'Luan', hand: [SEAT1_CARD, card('s1-5', '5')], type: 'bot', personality: 'luan' },
      ],
    }));
    await reveal();
    await act(async () => view.result.current.playCards([SEAT0_LEAD.id]));
    for (let i = 0; i < 80 && view.result.current.gameState?.currentTurnIndex === 2; i++) await wait(50);
    expect(view.result.current.gameState?.currentTurnIndex).toBe(1);
    expect(cover()).toBeNull();
    expect(inHand(besi)).toBe(false);
    expect(await coverAfter()).toBeGreaterThan(200);
    expect(coverFor('Besi')).toBe(true);
    await view.unmount();
  });

  it('asks nobody once the last card has ended the round', async () => {
    const view = await mount({ ...LEADING, players: [{ ...LEADING.players[0], hand: [SEAT0_LEAD] }, LEADING.players[1]] });
    await reveal();
    await act(async () => view.result.current.playCards([SEAT0_LEAD.id]));
    expect(view.result.current.gameState?.roundOver).toBe(true);
    for (let i = 0; i < 50; i++) await wait(50);
    expect(cover()).toBeNull();
    await view.unmount();
  });

  it("leaves the last holder's own hand up through a bot's turn, and asks nothing of a player who still holds it", async () => {
    const besi: Card = card('s2-J', 'J');
    const three = turnOfRound(LEADING, 0, {
      players: [
        LEADING.players[0],
        { id: 'player_1', name: 'Besi', hand: [besi, card('s2-6', '6')], type: 'human' },
        { id: 'player_2', name: 'Luan', hand: [SEAT1_CARD, card('s1-5', '5')], type: 'bot', personality: 'luan' },
      ],
    });
    const view = await mount(three);
    await reveal();
    await act(async () => view.result.current.playCards([SEAT0_LEAD.id]));
    expect(view.result.current.gameState?.currentTurnIndex).toBe(2);
    await gone();
    expect(cover()).toBeNull();
    expect(inHand(SEAT0_REST)).toBe(true);
    expect(inHand(besi)).toBe(false);
    await view.unmount();
  });

  it('never covers a table with one human', async () => {
    const view = await mount(
      turnOfRound(LEADING, 0, { players: [LEADING.players[0], { ...LEADING.players[1], type: 'bot', personality: 'luan' }] })
    );
    expect(cover()).toBeNull();
    expect(cardShown(SEAT0_REST)).toBe(true);
    await view.unmount();
  });

  it('keeps the exchange winner the device through the ceremony, then covers it for the loser who leads', async () => {
    const winnerCard = card('s0-8', '8');
    const loserCard = card('s1-6', '6');
    const given = card('s0-9', '9');
    const view = await mount(
      state({
        players: [
          { id: 'player_0', name: 'Ana', hand: [winnerCard, given, card('s1-a', 'A')], type: 'human' },
          { id: 'player_1', name: 'Besi', hand: [loserCard, card('s1-5', '5')], type: 'human' },
        ],
        currentTurnIndex: 1,
        lastPlayedCombination: null,
        lastPlayedBy: 1,
        openingCard: null,
        playedRanks: aThreePlayed(),
        exchangePhase: { kind: 'open', winnerIdx: 0, loserIdx: 1, cardFromLoser: card('s1-a', 'A') },
      })
    );
    expect(coverFor('Ana')).toBe(true);
    await reveal();
    expect(inHand(winnerCard)).toBe(true);

    await act(async () => view.result.current.chooseExchangeCard(given.id));
    expect(view.result.current.exchangeAnnouncing).toBe(true);
    await gone();
    expect(cover()).toBeNull();
    expect(inHand(winnerCard)).toBe(true);
    expect(inHand(loserCard)).toBe(false);

    await act(async () => view.result.current.acknowledgeExchange());
    expect(coverFor('Besi')).toBe(true);
    expect(inHand(winnerCard)).toBe(false);
    await reveal();
    expect(cardShown(loserCard)).toBe(true);
    await view.unmount();
  });

  it('puts the cover in the dialog a question leaves, never in a second one beside it', async () => {
    const view = await mount(LEADING);
    await reveal();
    await act(async () => { await fireEvent.press(screen.getByLabelText(t('gameTable.settingsA11yLabel'))); });
    await act(async () => { await fireEvent.press(screen.getByLabelText(t('gameSettingsSheet.exit'))); });
    await act(async () => view.result.current.playCards([SEAT0_LEAD.id]));
    expect(cover()).toBeNull();
    expect(inHand(SEAT1_CARD)).toBe(false);
    const dialog = () => screen.getByTestId('modal-orientation-root', hideAll);
    const asking = dialog();
    for (let i = 0; i < 30; i++) await wait(50);
    expect(cover()).toBeNull();

    await act(async () => { await fireEvent.press(screen.getByTestId('confirm-cancel')); });
    expect(coverFor('Besi')).toBe(true);
    expect(dialog() === asking).toBe(true);
    await reveal();
    expect(cardShown(SEAT1_CARD)).toBe(true);
    await view.unmount();
  });

  it("goes home on Android's back while the cover is up, the match kept and no hand seen; elsewhere the cover answers nothing", async () => {
    mockHome.mockClear();
    const view = await mount(LEADING);
    expect(coverFor('Ana')).toBe(true);
    await act(async () => { await fireEvent(screen.getByLabelText(t('offlineGame.handOffTitle', { name: 'Ana' })), 'requestClose'); });
    for (let ms = 0; ms < 2000; ms += 50) {
      expect(inHand(SEAT0_LEAD) || inHand(SEAT1_CARD)).toBe(false);
      await wait(50);
    }
    expect(mockHome.mock.calls).toEqual(Platform.OS === 'android' ? [['/']] : []);
    expect(view.result.current.gameState?.players[0].hand).toHaveLength(2);
    // Nor is the way home a moment to press the cover open in.
    expect(coverFor('Ana')).toBe(Platform.OS !== 'android');
    await view.unmount();
  });

  it('warns that quitting loses the match, since no save brings it back', async () => {
    const view = await mount(LEADING);
    await reveal();
    await act(async () => { await fireEvent.press(screen.getByLabelText(t('gameTable.settingsA11yLabel'))); });
    await act(async () => { await fireEvent.press(screen.getByLabelText(t('gameSettingsSheet.exit'))); });
    expect(screen.getByText(/match will be lost/)).toBeTruthy();
    await view.unmount();
  });
});
