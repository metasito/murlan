// tests/native/handRow.test.tsx — the hand row gates arranging on the exchange, rendered without
// the table around it.
//
// While a card is withheld or lent the fan is drawn without the state's hand, so a move there
// would land a slot away from where it was asked for: the row turns arranging off. A card offers
// its move actions exactly when the row passes `onReorder`, which is what is read here.
import { afterEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, screen, render, fireEvent, within } from '@testing-library/react-native';
import { makeMutable, ReduceMotion, ReducedMotionConfig } from 'react-native-reanimated';
import { getAnimatedStyle } from './harness/animatedStyle';
import { setReduceFlashes } from '@/lib/accessibility';
import type { CardFrom } from '@/components/flightPose';
import { setMotion } from './harness/env';
import { touch } from './harness/touch';
import { HandRow } from '@/components/table/handRow';
import type { Pass } from '@/components/table/lamps';
import type { TableFacts } from '@/lib/table/stagedPlay';
import type { ExchangeStages } from '@/components/table/exchangeModel';
import type { ExchangeAnnounceData } from '@/lib/game/sharedGameFlow';
import type { Card, Rank } from '@/lib/game/gameEngine';
import { StyleSheet } from 'react-native';
import { Colors, Hold, Motion } from '@/lib/theme';
import { handCardSize } from '@/components/cardFaceModel';
import { stillSelection, storeOf } from './tapHelpers';

/** A phone so slow that no transition commits. */
const mockSlow = { now: false };
jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react');
  return { ...actual, startTransition: (work: () => void) => (mockSlow.now ? undefined : actual.startTransition(work)) };
});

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

/** The table's lamps with the viewer's own at `bottom`, lit before at `from`. */
const lampsWith = (bottom = makeMutable(0), from: Pass['from'] | null = null) => ({
  bottom,
  right: makeMutable(from === 'right' ? 1 : 0),
  top: makeMutable(from === 'top' ? 1 : 0),
  left: makeMutable(from === 'left' ? 1 : 0),
  pass: makeMutable<Pass | null>(null),
});

function view(exchange: { shown: ExchangeAnnounceData | null; stages: ExchangeStages }, moveTo = jest.fn(), moves = { seq: 0, ownPlay: false }, { hand = HAND, onTurn = false, lamp = makeMutable(1), scale = 1, store = storeOf(), lamps = lampsWith(lamp), onOrigins = (_: ReadonlyMap<string, CardFrom>) => {} } = {}) {
  return (
    <HandRow
      facts={{ ...facts, hand }}
      turnShown={false} handOnTurn={onTurn} lit
      moves={moves}
      rejectX={makeMutable(0)}
      lamp={{ lamps, burns: true, mine: true }}
      viewerSeat={0}
      arrangement={{ arranged: hand, moveTo, order: hand.map((c) => c.id) }}
      exchange={{ ...exchange, giveableIds: undefined, lifted: makeMutable<string[]>([]) }}
      deal={{ key: 1, hand: undefined }}
      geometry={{ availW: 600, roomW: 456, raise: 0, ceiling: Infinity, scale, onOrigins }}
      selection={{ store, ui: stillSelection(), onActivate: () => {}, onClear: () => {} }}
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
  afterEach(() => {
    mockSlow.now = false;
    setReduceFlashes(false);
  });

  it('takes its own time, whatever gap the last play left', async () => {
    jest.useFakeTimers();
    const none = { shown: null, stages: stages('waiting') };
    const shown = (hand: Card[], onTurn: boolean) => view(none, undefined, undefined, { hand, onTurn });
    const cards = [card('3'), card('4'), card('5'), card('6'), card('7')];
    const scaleOf = () => (getAnimatedStyle(screen.getByTestId('hand-card-7_spades')).transform as Record<string, number>[]).find((t) => 'scaleX' in t || 'scale' in t);
    const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
    const { rerender, unmount } = await render(shown(cards, true));
    await pass(1000);
    const large = scaleOf();
    await rerender(shown(cards.slice(1), false));
    await pass(1000);
    await rerender(shown(cards.slice(1), true));
    await pass(16);
    expect(scaleOf()).not.toEqual(large);
    await pass(Motion.handRise + 16);
    expect(scaleOf()).toEqual(large);
    await unmount();
    jest.useRealTimers();
  });

  const light = () => screen.queryByTestId('hand-lamplight', { includeHiddenElements: true });
  /** As drawn: laid out for the turn, the hand is scaled down to the size it waits at. */
  const width = () => {
    const card = screen.getByTestId('hand-card-3_spades');
    const { transform } = getAnimatedStyle(card) as { transform: Record<string, number>[] };
    return (StyleSheet.flatten(card.props.style) as { width: number }).width * (transform.find((t) => 'scaleX' in t)?.scaleX ?? 1);
  };
  const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
  const grown = (to = 1) => {
    const { transform } = getAnimatedStyle(screen.getByTestId('hand-card-4_spades')) as { transform: Record<string, number>[] };
    return transform.flatMap((t) => [t.scale, t.scaleX]).filter((v) => v !== undefined).every((v) => v === to);
  };
  const turnComes = async (motion: 'on' | 'off' = 'off', flashesLess = false, store = storeOf(), from: Pass['from'] | null = null) => {
    jest.useFakeTimers();
    setReduceFlashes(flashesLess);
    await setMotion(motion);
    const lamps = lampsWith(undefined, from);
    const lamp = lamps.bottom;
    const none = { shown: null, stages: stages('waiting') };
    const [moveTo, moves] = [jest.fn(), { seq: 0, ownPlay: false }];
    const shown = (onTurn: boolean) => view(none, moveTo, moves, { hand: [card('3'), card('4'), card('5')], onTurn, lamps, store });
    const { rerender, unmount } = await render(shown(false));
    const small = width();
    expect(light()).toBeNull();
    await rerender(shown(true));
    const end = async () => {
      await unmount();
      jest.useRealTimers();
    };
    /** Its lamp has begun to burn, and the seat's before it to go out. */
    const passes = () => act(async () => {
      if (from) lamps.pass.set({ from, to: 'bottom' });
      lamp.set(0.1);
    });
    return { lamp, passes, small, end, goes: () => rerender(shown(false)) };
  };

  const picture = () => {
    let at = light()!;
    while (at.children.length) at = at.children[0] as typeof at;
    return getAnimatedStyle(at) as { opacity: number; transform: { translateX?: number }[] };
  };
  /** How far off the hand's middle the light is, to the right. */
  const aside = () => picture().transform.find((t) => t.translateX !== undefined)!.translateX!;
  /** Put out, it goes within the hand's own short time, and not at once. */
  const fadesOut = async () => {
    const { opacity } = picture();
    await pass(Motion.handResize / 2);
    expect(picture().opacity).toBeGreaterThan(0);
    expect(picture().opacity).toBeLessThan(opacity);
    await pass(Motion.handResize / 2 + 32);
    expect(light()).toBeNull();
  };

  it.each([
    ['right', 1],
    ['left', -1],
    ['top', 0],
    [null, 0],
  ] as const)('comes nearer with its lamp, whose light comes from the seat it leaves (%s) and rests over it until it is touched', async (from, side) => {
    const { lamp, passes, small, end } = await turnComes('off', false, storeOf(), from);
    await pass(300);
    const first = aside();
    expect(Math.sign(Math.round(first))).toBe(side);
    expect(width()).toBeCloseTo(small, 3);
    await passes();
    await pass(32);
    expect(width()).toBeGreaterThan(small + 0.5);
    await act(async () => lamp.set(1));
    await pass(Motion.handRise / 4);
    if (side !== 0) expect(aside() / first).toBeLessThan(0.9);
    if (side !== 0) expect(aside() / first).toBeGreaterThan(0.05);
    await pass(Motion.handRise);
    expect(aside()).toBeCloseTo(0, 5);
    await touch(screen.getByTestId('hand-row'));
    await fadesOut();
    await end();
  });

  it.each([
    ['before the lamp', false],
    ['on its way', true],
  ])('has no more light from a touch on, %s, and is soon there', async (_, risen) => {
    const { lamp, small, end } = await turnComes();
    if (risen) await act(async () => lamp.set(0.1));
    await pass(100);
    expect(light()).not.toBeNull();
    await touch(screen.getByTestId('hand-row'));
    await fadesOut();
    await act(async () => lamp.set(1));
    await pass(32);
    await pass(Hold.secondTap + Motion.handResize + 32);
    expect(light()).toBeNull();
    expect(width()).toBeGreaterThan(small + 0.5);
    expect(grown()).toBe(true);
    await end();
  });

  it('has none over a card chosen before the turn, whose head stands out of it, nor once one is chosen without a touch', async () => {
    const before = await turnComes('off', false, storeOf(['4_spades']));
    expect(light()).toBeNull();
    await before.end();

    const store = storeOf();
    const { end } = await turnComes('off', false, store);
    expect(light()).not.toBeNull();
    await act(async () => store.set({ ...store.get(), ids: ['4_spades'] }));
    await fadesOut();
    await end();
  });

  it('is as soon there from a touch where light may not run over it', async () => {
    const { lamp, end } = await turnComes('off', true);
    expect(light()).toBeNull();
    await act(async () => lamp.set(1));
    await pass(100);
    expect(grown()).toBe(false);
    await touch(screen.getByTestId('hand-row'));
    await pass(Hold.secondTap + Motion.handResize + 32);
    expect(grown()).toBe(true);
    await end();
  });

  it('is soon there, with no more light, once a card is moved by its action', async () => {
    const { lamp, end } = await turnComes();
    await act(async () => lamp.set(1));
    await pass(200);
    expect(light()).not.toBeNull();
    await fireEvent(movable()[0], 'accessibilityAction', { nativeEvent: { actionName: 'moveCardRight' } });
    await fadesOut();
    await pass(Motion.handResize + 32);
    expect(grown()).toBe(true);
    await end();
  });

  it('has its light though the lamp comes before the row has followed the turn', async () => {
    mockSlow.now = true;
    const { lamp, small, end } = await turnComes();
    await act(async () => lamp.set(0.1));
    await pass(16);
    expect(width()).toBeCloseTo(small, 3);
    await pass(116);
    await pass(64);
    expect(width()).toBeGreaterThan(small + 0.5);
    expect(light()).not.toBeNull();
    await end();
  });

  it('stays as soon there from a touch that comes before the row has followed the turn', async () => {
    mockSlow.now = true;
    const { lamp, small, end } = await turnComes();
    await pass(16);
    await touch(screen.getByTestId('hand-row'));
    await act(async () => lamp.set(1));
    await pass(116);
    expect(width()).toBeLessThan(small + 0.5);
    await pass(Hold.secondTap + Motion.handResize + 32);
    expect(grown()).toBe(true);
    await end();
  });

  it('lets a card played before it has come leave from where that is drawn', async () => {
    jest.useFakeTimers();
    const none = { shown: null, stages: stages('waiting') };
    const lamp = makeMutable(0);
    let origins: ReadonlyMap<string, CardFrom> = new Map();
    const shown = (onTurn: boolean) => view(none, undefined, undefined, { hand: [card('3'), card('4'), card('5')], onTurn, lamp, onOrigins: (o) => void (origins = o) });
    const from = () => {
      const { x, y, scale } = origins.get('3_spades')!;
      return { x, y, scale };
    };
    const { rerender, unmount } = await render(shown(false));
    await pass(100);
    const [waiting, small] = [from(), width()];
    await rerender(shown(true));
    await pass(150);
    expect(width()).toBeCloseTo(small, 3);
    for (const key of ['x', 'y', 'scale'] as const) expect(from()[key]).toBeCloseTo(waiting[key], 3);
    await act(async () => lamp.set(1));
    await pass(200);
    expect(from().scale / waiting.scale).toBeCloseTo(width() / small, 3);
    await unmount();
    jest.useRealTimers();
  });

  it('closes the gap of a played card though the turn is back before every card has set off', async () => {
    jest.useFakeTimers();
    await setMotion('off');
    const none = { shown: null, stages: stages('waiting') };
    const lamp = makeMutable(1);
    const [moveTo, moves, store] = [jest.fn(), { seq: 0, ownPlay: false }, storeOf()];
    const all = ['3', '4', '5', '6', '7', '8', '9'].map((r) => card(r as Card['rank']));
    const shown = (hand: Card[], onTurn: boolean) => view(none, moveTo, moves, { hand, onTurn, lamp, store });
    const { rerender, unmount } = await render(shown(all, true));
    await pass(Motion.handRise + 200);
    await rerender(shown(all.slice(0, -1), false));
    await pass(16);
    await act(async () => lamp.set(0));
    await rerender(shown(all.slice(0, -1), true));
    await pass(16);
    await act(async () => lamp.set(1));
    await pass(Motion.handRise + 500);
    const off = all.slice(0, -1).map((c) => {
      const { transform } = getAnimatedStyle(screen.getByTestId(`hand-card-${c.id}`)) as { transform: Record<string, number>[] };
      return Math.abs(transform.find((t) => 'translateX' in t)!.translateX);
    });
    expect(Math.max(...off)).toBeLessThan(0.5);
    await unmount();
    jest.useRealTimers();
  });

  it.each([10, 14, 18])('stands still under a second tap, a hand of %s, whenever the first comes, and grows on after it', async (n) => {
    jest.useFakeTimers();
    await setMotion('off');
    const none = { shown: null, stages: stages('waiting') };
    const [moveTo, moves, store] = [jest.fn(), { seq: 0, ownPlay: false }, storeOf()];
    const suits = ['spades', 'hearts', 'clubs', 'diamonds'] as const;
    const hand = Array.from({ length: n }, (_, i): Card => ({ ...card(`${3 + (i >> 2)}` as Rank), id: `c${i}`, suit: suits[i % 4] }));
    const drawn = () =>
      hand.map((c) => {
        const view = screen.getByTestId(`hand-card-${c.id}`);
        return [StyleSheet.flatten(view.props.style).left, getAnimatedStyle(view)];
      });
    for (const first of [0, 60, 120, 400]) {
      const lamp = makeMutable(0);
      const shown = (onTurn: boolean) => view(none, moveTo, moves, { hand, onTurn, lamp, store });
      const { rerender, unmount } = await render(shown(false));
      await rerender(shown(true));
      await pass(16);
      await act(async () => lamp.set(1));
      await pass(first);
      await touch(screen.getByTestId('hand-row'));
      const seen = drawn();
      for (const ms of [60, 60, 80, 50]) {
        await pass(ms);
        expect(drawn()).toEqual(seen);
      }
      await touch(screen.getByTestId('hand-row'));
      await pass(250);
      expect(drawn()).toEqual(seen);
      await pass(Hold.secondTap + Motion.handResize);
      expect(drawn()).not.toEqual(seen);
      for (const [, style] of drawn()) expect((style as { transform: Record<string, number>[] }).transform.flatMap((t) => t.scaleX ?? [])).toEqual([1]);
      await unmount();
    }
    jest.useRealTimers();
  });

  it('comes within 400 ms of the turn, whatever keeps the lamp', async () => {
    const { small, end } = await turnComes();
    await pass(400 + 32);
    expect(width()).toBeGreaterThan(small + 0.5);
    await end();
  });

  it.each([true, false])('keeps up with a table that grows round it, on the turn: %s', async (onTurn) => {
    jest.useFakeTimers();
    const lamp = makeMutable(onTurn ? 1 : 0);
    const none = { shown: null, stages: stages('waiting') };
    const shown = (scale: number) => view(none, undefined, undefined, { hand: [card('3'), card('4'), card('5')], onTurn, lamp, scale });
    const { rerender, unmount } = await render(shown(1));
    await pass(1000);
    await rerender(shown(1.4));
    await pass(Motion.handRise + 200);
    expect(grown(onTurn ? 1 : handCardSize(1.4, false, false).scale / handCardSize(1.4, true, false).scale)).toBe(true);
    await unmount();
    jest.useRealTimers();
  });

  it('has none once it goes back, and none under reduced motion, where it is large at once', async () => {
    const first = await turnComes();
    await act(async () => first.lamp.set(1));
    await pass(200);
    await first.goes();
    expect(light()).toBeNull();
    await first.end();

    const still = await turnComes('on');
    expect(light()).toBeNull();
    await pass(16);
    expect(width()).toBeGreaterThan(still.small);
    await still.end();
  });
});
