// tests/native/tableKeys.test.tsx — PASSA and GIOCA say what a tap will do before it is made: GIOCA's
// face and the combination it names, the exchange's give naming its card, keys that can do nothing
// fading out, and the viewer's own deadline running round both keys in its urgent window.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { bootFeedback, haptics, settle, sounds } from './helpers/feedback';
import { activate } from './tapHelpers';
import { getAnimatedStyle } from './harness/animatedStyle';
import { PAIR, tableAfter } from './helpers/landing';
import { GameTable } from '@/components/GameTable';
import { CLOCK_RUNNING_OUT_SECONDS, urgentThresholdSeconds } from '@/components/turnTimerUi';
import { setMotionPreference } from '@/lib/accessibility';
import { Colors } from '@/lib/theme';
import { offlineTurnSeconds } from '@/lib/game/turnSchedule';
import { cardSpokenName } from '@/lib/cardNames';
import { t } from '@/lib/i18n';
import { comboName } from '@/lib/comboName';
import { choiceOpensAt } from '@/lib/timeline/exchangeTimeline';
import { dealEndMs } from '@/lib/timeline/dealTimeline';
import type { Card, Combination, GameState, Player, Rank, Suit } from '@/lib/game/gameEngine';
import { aThreePlayed } from '../support/game';
import { emptyRankTally, getRankStrength } from '@/lib/game/gameEngine';

const HUMAN_TURN_SECONDS = offlineTurnSeconds('standard')!;
const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};
const card = (rank: Rank, suit: Suit): Card => ({ id: `${rank}_${suit}`, rank, suit, isJoker: false });
const SEVEN_H = card('7', 'hearts');
const SEVEN_C = card('7', 'clubs');
const NINE = card('9', 'spades');
const FIVE = card('5', 'hearts');
const KING = card('K', 'diamonds');
const FIVE_PILE: Combination = { type: 'pair', cards: [card('5', 'clubs'), card('5', 'spades')], strength: getRankStrength('5') };
const seat = (id: string, name: string, hand: Card[]): Player => ({ id, name, hand, type: 'human' });

const state = (over: Partial<GameState> = {}): GameState => ({
  players: [seat('player_0', 'Ana', [SEVEN_H, SEVEN_C, NINE]), seat('player_1', 'Bea', [card('4', 'clubs')])],
  currentTurnIndex: 0,
  lastPlayedCombination: FIVE_PILE,
  lastPlayedBy: 1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 3, kind: 'play', seat: 1 },
  ...over,
});
const EXCHANGE = (): GameState =>
  state({
    players: [seat('player_0', 'Ana', [FIVE, KING]), seat('player_1', 'Bea', [card('4', 'clubs')])],
    lastPlayedCombination: null,
    lastPlayedBy: -1,
    playedRanks: emptyRankTally(),
    lastMove: { seq: 0, kind: 'deal' },
    exchangePhase: { kind: 'open', winnerIdx: 0, loserIdx: 1, cardFromLoser: card('2', 'spades') },
  });
const OPENS = dealEndMs([2, 1], 600) + choiceOpensAt(false);

const noop = () => {};
const table = (gameState: GameState) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <GameTable gameState={gameState} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
  </SafeAreaProvider>
);

const all = { includeHiddenElements: true };
const step = async (ms: number) => {
  for (let at = 0; at < ms; at += 16) await act(async () => jest.advanceTimersByTime(16));
};
const press = async (c: Card) => {
  await act(async () => {
    await activate(screen.getAllByLabelText(cardSpokenName(c, t))[0]);
  });
  await step(32);
};
const face = () => ['ready', 'soft', 'dim'].filter((f) => screen.queryByTestId(`gioca-face-${f}`, all) !== null);
const sub = () => screen.queryByTestId('btn-gioca-sub', all)?.props.children ?? null;
const opacity = (id: string) => (getAnimatedStyle(screen.getByTestId(id, all)) as { opacity?: number }).opacity ?? 1;
const blocked = (id: string) => screen.getByTestId(id, all).props.pointerEvents === 'none';

describe('GIOCA before the tap', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('is fully lit only for a selection it will play, and names that combination', async () => {
    const r = await render(table(state()));
    expect(face()).toEqual(['soft']);
    expect(sub()).toBeNull();

    await press(SEVEN_H);
    expect(face()).toEqual(['soft']);
    expect(sub()).toBeNull();

    await press(SEVEN_C);
    expect(face()).toEqual(['ready']);
    expect(sub()).toBe(comboName('pair', t));

    await press(NINE);
    expect(face()).toEqual(['soft']);
    expect(sub()).toBeNull();
    expect(screen.getByTestId('btn-gioca').props.accessibilityState?.disabled).toBeUndefined();
    await r.unmount();
  });

  it('is dim off the viewer’s turn, whatever is staged', async () => {
    const r = await render(table(state({ currentTurnIndex: 1 })));
    await press(SEVEN_H);
    expect(face()).toEqual(['dim']);
    await r.unmount();
  });
});

describe('the exchange’s give', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('names the picked card on the key and in its name, and asks above the hand rather than in the chip', async () => {
    const r = await render(table(EXCHANGE()));
    await step(OPENS + 32);
    expect(face()).toEqual(['soft']);
    expect(sub()).toBeNull();
    const prompt = screen.getByTestId('exchange-prompt');
    expect(within(prompt).queryAllByText(t('exchange.chipGive', { name: 'Bea' }), all).length).toBeGreaterThan(0);
    expect(prompt.props.accessibilityLabel).toBe(t('exchange.chipGive', { name: 'Bea' }));
    expect(within(screen.getByTestId('game-hud-stack')).queryAllByText(t('exchange.chipGive', { name: 'Bea' }), all)).toHaveLength(0);

    await press(FIVE);
    expect(face()).toEqual(['ready']);
    expect(sub()).toBe('5♥');
    expect(screen.getByTestId('btn-gioca').props.accessibilityLabel).toBe(
      t('exchange.confirmA11yReady', { card: cardSpokenName(FIVE, t), name: 'Bea' })
    );
    await r.unmount();
  });

  it('fades PASSA, which can do nothing there, and keeps GIOCA', async () => {
    const r = await render(table(EXCHANGE()));
    await step(OPENS + 400);
    expect(opacity('passa-slot')).toBe(0);
    expect(blocked('passa-slot')).toBe(true);
    expect(opacity('gioca-slot')).toBe(1);
    expect(blocked('gioca-slot')).toBe(false);
    await r.unmount();
  });
});

describe('keys under a result', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('fade both keys out once the round is over, and keep them while it is played', async () => {
    const r = await render(table(state()));
    await step(400);
    expect([opacity('passa-slot'), opacity('gioca-slot')]).toEqual([1, 1]);
    await act(async () => r.rerender(table(state({ roundOver: true, finishingOrder: ['player_1', 'player_0'] }))));
    await step(400);
    expect([opacity('passa-slot'), opacity('gioca-slot')]).toEqual([0, 0]);
    expect([blocked('passa-slot'), blocked('gioca-slot')]).toEqual([true, true]);
    expect(opacity('hand-slot')).toBe(1);
    await r.unmount();
  });

  it('fade the hand out under the match board, out of reach and out of the accessibility tree', async () => {
    const over = state({ roundOver: true, finishingOrder: ['player_0', 'player_1'] });
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable
          gameState={over}
          viewerSeat={0}
          onPlay={noop}
          onPass={noop}
          onQuit={noop}
          onExchangeGive={noop}
          matchScore={{ scores: { player_0: 21 }, target: 21 }}
          matchOver
          matchWinners={['player_0']}
          matchActions={{ onHome: noop, again: null }}
        />
      </SafeAreaProvider>
    );
    await step(400);
    expect(opacity('hand-slot')).toBe(0);
    expect(blocked('hand-slot')).toBe(true);
    expect(screen.getByTestId('hand-slot', all).props.accessibilityElementsHidden).toBe(true);
    await r.unmount();
  });

  it('take no tap while they fade back in, only once they are there', async () => {
    const r = await render(table(state({ roundOver: true, finishingOrder: ['player_1', 'player_0'] })));
    await step(400);
    await act(async () => r.rerender(table(state())));
    await step(32);
    expect(opacity('passa-slot')).toBeLessThan(1);
    expect([blocked('passa-slot'), blocked('gioca-slot')]).toEqual([true, true]);
    await step(400);
    expect([opacity('passa-slot'), opacity('gioca-slot')]).toEqual([1, 1]);
    expect([blocked('passa-slot'), blocked('gioca-slot')]).toEqual([false, false]);
    await r.unmount();
  });

  it('stay in reach when reduced motion is turned off while they are shown', async () => {
    setMotionPreference('on');
    const r = await render(table(state({ roundOver: true, finishingOrder: ['player_1', 'player_0'] })));
    await step(32);
    await act(async () => r.rerender(table(state())));
    await step(32);
    expect([blocked('passa-slot'), blocked('gioca-slot')]).toEqual([false, false]);
    await act(async () => setMotionPreference('off'));
    expect([blocked('passa-slot'), blocked('gioca-slot')]).toEqual([false, false]);
    setMotionPreference('system');
    await r.unmount();
  });
});

describe('the keys’ countdown', () => {
  const urgentAt = (HUMAN_TURN_SECONDS - urgentThresholdSeconds(HUMAN_TURN_SECONDS)) * 1000;
  const emberAt = (HUMAN_TURN_SECONDS - CLOCK_RUNNING_OUT_SECONDS) * 1000;
  const shown = () => screen.queryAllByTestId('key-clock', all).map((el) => (getAnimatedStyle(el) as { opacity?: number }).opacity ?? 1);
  const bars = () => screen.getAllByTestId('key-clock-bar', all);
  const inks = () => [...new Set(bars().map((n) => StyleSheet.flatten(n.props.style).backgroundColor))];
  const drawn = () => JSON.stringify(bars().map((n) => getAnimatedStyle(n)));
  const at = async (ms: number, from: number) => act(async () => jest.advanceTimersByTime(ms - from));

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    setMotionPreference('system');
    jest.useRealTimers();
  });

  it('runs round both keys in gold from the urgent threshold, and turns ember with the chip', async () => {
    expect(urgentThresholdSeconds(HUMAN_TURN_SECONDS)).toBe(12);
    const r = await render(tableAfter({ by: 1, combo: PAIR, turn: 0, turnSeconds: HUMAN_TURN_SECONDS }));
    await at(urgentAt - 200, 0);
    expect(shown()).toEqual([0, 0]);
    await at(urgentAt + 200, urgentAt - 200);
    expect(shown()).toEqual([1, 1]);
    expect(inks()).toEqual([Colors.goldLit]);
    await at(emberAt - 200, urgentAt + 200);
    expect(inks()).toEqual([Colors.goldLit]);
    await at(emberAt + 200, emberAt - 200);
    expect(inks()).toEqual([Colors.ember]);
    await r.unmount();
  });

  it('adds no cue of its own: the last seconds are the one moment, its sound and its tap', async () => {
    const r = await render(tableAfter({ by: 1, combo: PAIR, turn: 0, turnSeconds: HUMAN_TURN_SECONDS }));
    await at(urgentAt, 0);
    const before = haptics().length;
    for (let ms = urgentAt; ms < HUMAN_TURN_SECONDS * 1000 - 100; ms += 1000) await settle(1000);
    const cues = haptics().slice(before);
    expect(cues).toEqual(['impactMedium']);
    expect(sounds().filter((s) => s === 'clockRunningOut')).toHaveLength(1);
    await r.unmount();
  });

  it('steps once a second under reduced motion instead of sweeping', async () => {
    setMotionPreference('on');
    const r = await render(tableAfter({ by: 1, combo: PAIR, turn: 0, turnSeconds: HUMAN_TURN_SECONDS }));
    await at(urgentAt + 100, 0);
    expect(shown()).toEqual([1, 1]);
    const first = drawn();
    await at(urgentAt + 600, urgentAt + 100);
    expect(drawn()).toBe(first);
    await at(urgentAt + 1100, urgentAt + 600);
    const second = drawn();
    expect(second).not.toBe(first);
    await at(urgentAt + 1600, urgentAt + 1100);
    expect(drawn()).toBe(second);
    await r.unmount();
  });

  it('is not mounted on a seat’s turn', async () => {
    const r = await render(tableAfter({ by: 0, combo: PAIR, turn: 1, turnSeconds: HUMAN_TURN_SECONDS }));
    await act(async () => jest.advanceTimersByTime(emberAt + 1000));
    expect(screen.queryAllByTestId('key-clock', all)).toEqual([]);
    await r.unmount();
  });
});
