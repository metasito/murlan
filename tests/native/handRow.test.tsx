// tests/native/handRow.test.tsx — the hand row gates arranging on the exchange, rendered without
// the table around it.
//
// While a card is withheld or lent the fan is drawn without the state's hand, so a move there
// would land a slot away from where it was asked for: the row turns arranging off. A card offers
// its move actions exactly when the row passes `onReorder`, which is what is read here.
import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, screen, render, fireEvent, within } from '@testing-library/react-native';
import { makeMutable, ReduceMotion, ReducedMotionConfig } from 'react-native-reanimated';
import { getAnimatedStyle } from './harness/animatedStyle';
import { setMotion } from './harness/env';
import { HandRow } from '@/components/table/handRow';
import type { Pass } from '@/components/table/lamps';
import type { TableFacts } from '@/lib/table/stagedPlay';
import type { ExchangeStages } from '@/components/table/exchangeModel';
import type { ExchangeAnnounceData } from '@/lib/game/sharedGameFlow';
import type { Card, Rank } from '@/lib/game/gameEngine';
import { StyleSheet } from 'react-native';
import { Colors, Motion } from '@/lib/theme';
import { stillSelection, storeOf } from './tapHelpers';

const card = (rank: Rank): Card => ({ id: `${rank}_spades`, suit: 'spades', rank, isJoker: false });
const HAND = [card('3'), card('4'), card('5')];
const RECEIVED = HAND[1];

const facts: TableFacts = {
  hand: HAND,
  demand: { toBeat: null, mustInclude: null },
  isMyTurn: false,
  isFinished: false,
};

const ANNOUNCED: ExchangeAnnounceData = {
  winnerName: 'Ana',
  loserName: 'Besi',
  winnerIdx: 0,
  loserIdx: 1,
  twoJokers: false, oneWay: false,
  cardReceived: RECEIVED,
  cardGiven: card('7'),
};
const stages = (receive: ExchangeStages['receive'], give: ExchangeStages['give'] = 'landed'): ExchangeStages => ({
  key: '1>0',
  receive,
  give,
  ready: false,
});

function view(exchange: { shown: ExchangeAnnounceData | null; stages: ExchangeStages }, moveTo = jest.fn(), moves = { seq: 0, ownPlay: false }, { hand = HAND, onTurn = false } = {}) {
  return (
    <HandRow
      facts={{ ...facts, hand }}
      turnShown={false} handOnTurn={onTurn} lit
      moves={moves}
      rejectX={makeMutable(0)}
      glint={{ at: makeMutable(1), cards: makeMutable(3), pass: makeMutable<Pass | null>(null), out: () => {} }}
      viewerSeat={0}
      arrangement={{ arranged: hand, moveTo, order: hand.map((c) => c.id) }}
      exchange={{ ...exchange, giveableIds: undefined, lifted: makeMutable<string[]>([]) }}
      deal={{ key: 1, hand: undefined }}
      geometry={{ availW: 600, roomW: 456, raise: 0, ceiling: Infinity, scale: 1, onOrigins: () => {} }}
      selection={{ store: storeOf(), ui: stillSelection(), onActivate: () => {}, onClear: () => {} }}
    />
  );
}

const movable = () =>
  screen
    .queryAllByRole('button')
    .filter((node) => node.props.accessibilityActions?.some((a: { name: string }) => a.name === 'moveCardRight'));

describe('the hand row arranges only a hand it draws whole', () => {
  it('offers every card its moves, and a move reaches the arrangement', async () => {
    const moveTo = jest.fn();
    await render(view({ shown: null, stages: stages('waiting') }, moveTo));
    expect(movable()).toHaveLength(HAND.length);

    await fireEvent(movable()[0], 'accessibilityAction', { nativeEvent: { actionName: 'moveCardRight' } });
    expect(moveTo).toHaveBeenCalledWith(HAND[0].id, 1);
  });

  it('turns arranging off while a received card is still in the air', async () => {
    await render(view({ shown: ANNOUNCED, stages: stages('flying') }));
    expect(screen.queryAllByRole('button')).toHaveLength(HAND.length - 1);
    expect(movable()).toHaveLength(0);
  });

  it('turns it off while the given card is lent back, before it leaves', async () => {
    await render(view({ shown: ANNOUNCED, stages: stages('landed', 'waiting') }));
    expect(screen.queryAllByRole('button')).toHaveLength(HAND.length + 1);
    expect(movable()).toHaveLength(0);
  });

  it('turns it back on once the card has landed', async () => {
    await render(view({ shown: ANNOUNCED, stages: stages('landed') }));
    expect(movable()).toHaveLength(HAND.length);
  });
});

describe('the card the exchange handed over', () => {
  const hidden = { includeHiddenElements: true };
  it('is edged in gold on that card alone, until the first own play', async () => {
    const r = await render(view({ shown: ANNOUNCED, stages: stages('landed') }));
    const edges = screen.getAllByTestId('hand-received-edge', hidden);
    expect(edges).toHaveLength(1);
    expect(StyleSheet.flatten(edges[0].props.style)).toMatchObject({ borderColor: Colors.accentText });
    expect(within(screen.getByTestId(`hand-card-${RECEIVED.id}`, hidden)).getByTestId('hand-received-edge', hidden)).toBeTruthy();

    await r.rerender(view({ shown: null, stages: stages('landed') }, jest.fn(), { seq: 1, ownPlay: false }));
    expect(screen.getAllByTestId('hand-received-edge', hidden)).toHaveLength(1);

    await r.rerender(view({ shown: null, stages: stages('landed') }, jest.fn(), { seq: 2, ownPlay: true }));
    expect(screen.queryByTestId('hand-received-edge', hidden)).toBeNull();
  });
});

describe('the card an exchange handed over', () => {
  it.each(['off', 'on'] as const)('stays marked while it is being found, reduced motion %s', async (motion) => {
    jest.useFakeTimers();
    await setMotion(motion);
    const row = (receive: ExchangeStages['receive']) => (
      <>
        <ReducedMotionConfig mode={motion === 'on' ? ReduceMotion.Always : ReduceMotion.Never} />
        {view({ shown: ANNOUNCED, stages: stages(receive) })}
      </>
    );
    const r = await render(row('flying'));
    await r.rerender(row('landed'));
    await act(async () => void jest.advanceTimersByTime(500));
    const mark = screen.getByTestId('hand-received-highlight', { includeHiddenElements: true });
    expect((getAnimatedStyle(mark) as { opacity: number }).opacity).toBe(1);
    await r.unmount();
    jest.useRealTimers();
  });
});

describe('a hand growing into its turn', () => {
  it('takes its own time, whatever gap the last play left', async () => {
    jest.useFakeTimers();
    const none = { shown: null, stages: stages('waiting') };
    const shown = (hand: Card[], onTurn: boolean) => view(none, undefined, undefined, { hand, onTurn });
    const cards = [card('3'), card('4'), card('5'), card('6'), card('7')];
    const scaleOf = () => (getAnimatedStyle(screen.getByTestId('hand-card-7_spades')).transform as Record<string, number>[]).find((t) => 'scaleX' in t || 'scale' in t);
    const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
    const { rerender, unmount } = await render(shown(cards, true));
    await pass(1000);
    await rerender(shown(cards.slice(1), false));
    await pass(1000);
    const still = scaleOf();
    await rerender(shown(cards.slice(1), true));
    await pass(16);
    expect(scaleOf()).not.toEqual(still);
    await pass(Motion.handResize + 16);
    expect(scaleOf()).toEqual(still);
    await unmount();
    jest.useRealTimers();
  });
});
