// tests/native/handDragPlay.test.tsx — cards dragged up out of the hand: played, refused, or put back.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getAnimatedStyle } from './harness/animatedStyle';
import type { Card, GameState, Player } from '@/lib/game/gameEngine';
import { gesturesOf } from './tapHelpers';
import { setMotion } from './harness/env';
import { aThreePlayed } from '../support/game';
import { SELECT_TILT } from '@/components/handLayout';

const mockRow: { gesture: Parameters<typeof gesturesOf>[0] | null } = { gesture: null };
jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual('react-native-gesture-handler') as Record<string, unknown>;
  return {
    ...actual,
    GestureStateManager: { activate: () => {} },
    GestureDetector: ({ gesture, children }: { gesture: { gestures?: { type: string }[] }; children: React.ReactNode }) => {
      if (gesture.gestures?.some((g) => g.type === 'TapGestureHandler')) mockRow.gesture = gesture as never;
      return children;
    },
  };
});

const { GameTable } = require('@/components/GameTable') as typeof import('@/components/GameTable');

const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 34, bottom: 0 } };
const card = (rank: Card['rank'], suit: Card['suit']): Card => ({ id: `${rank}_${suit}`, rank, suit, isJoker: false });
const HAND = [card('4', 'hearts'), card('4', 'spades'), card('7', 'hearts'), card('9', 'clubs')];
const [FOUR, OTHER_FOUR, SEVEN, NINE] = HAND;
const seat = (id: string, hand: Card[]): Player => ({ id, name: id, hand, type: 'human' });
const state = (over: Partial<GameState> = {}): GameState => ({
  players: [seat('player_0', HAND), seat('player_1', [card('K', 'spades')])],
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

const noop = () => {};
const step = async (ms: number) => {
  for (let at = 0; at < ms; at += 16) await act(async () => jest.advanceTimersByTime(16));
};
const wrapper = (c: Card) => screen.getByTestId(`hand-card-${c.id}`);
const row = () => StyleSheet.flatten(screen.getByTestId('hand-row').props.style) as { height: number };
const strip = (c: Card) => {
  const b = StyleSheet.flatten(wrapper(c).props.style) as { left: number; bottom: number; height: number };
  return { x: b.left + 6, y: row().height - b.bottom - b.height * 0.6 };
};
const pose = (c: Card) => {
  const { transform } = getAnimatedStyle(screen.queryByTestId(`hand-held-${c.id}`) ?? wrapper(c)) as unknown as { transform: Record<string, number>[] };
  return { x: transform[0].translateX, y: transform[1].translateY, rot: parseFloat(String(transform[2].rotate)) };
};
/** How far a card stands beside the line it rises on: its own long axis, as the fan holds it. */
const besideItsAxis = (c: Card) => {
  const { x, y, rot } = pose(c);
  const held = ((rot - (y < -1 ? SELECT_TILT : 0)) * Math.PI) / 180;
  return Math.abs(x * Math.cos(held) + y * Math.sin(held));
};
const order = () => screen.getAllByTestId(/^hand-card-/).map((n) => String(n.props.testID).slice('hand-card-'.length));
const gesture = () => gesturesOf(mockRow.gesture!);
const send = (name: string, e: unknown) => act(async () => (gesture().pan.config[name] as (e: unknown) => void)(e));
const touch = (at: { x: number; y: number }) => ({ handlerTag: 1, allTouches: [at] });

type Point = { x: number; y: number };
async function goTo(at: Point) {
  await send('onTouchesMove', touch(at));
  await step(32);
  await send('onUpdate', { ...at, velocityX: 0 });
  await step(32);
}
async function letGo(canceled = false) {
  await send('onDeactivate', { canceled });
  await send('onFinalize', { canceled });
  await step(16);
}
async function tap(c: Card) {
  const at = strip(c);
  const { config } = gesture().tap;
  await act(async () => (config.onBegin as (e: unknown) => void)(at));
  await act(async () => {
    (config.onActivate as (e: unknown) => void)(at);
    (config.onFinalize as (e: unknown) => void)(at);
  });
  await step(600);
}
/** Past the line, and well short of it. */
const CLOTH = -150;
/** A held card stands this much over the finger. */
const RISE = 8;
const LOW = -20;
async function lift(c: Card, by: number, holdMs = 0) {
  const from = strip(c);
  await send('onTouchesDown', touch(from));
  await step(holdMs);
  await goTo({ x: from.x, y: from.y + Math.min(by, -20) });
  await goTo({ x: from.x, y: from.y + by });
}

const onPlay = jest.fn((_: string[]) => {});
const onPass = jest.fn<() => void>();
const table = (s: GameState) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <GameTable gameState={s} viewerSeat={0} spectating={false} onPlay={onPlay} onPass={onPass} onQuit={noop} onExchangeGive={noop} />
  </SafeAreaProvider>
);
async function mount(s = state()) {
  const view = await render(table(s));
  await step(3000);
  return view;
}
/** Nothing out of the hand, and every card where the row put it. */
function expectWholeHand(cards = HAND) {
  expect(order().sort()).toEqual(cards.map((c) => c.id).sort());
  expect(screen.queryByTestId(/^hand-held-/)).toBeNull();
  expect(screen.queryAllByTestId('held-shadow')).toHaveLength(0);
  for (const c of cards) expect(besideItsAxis(c)).toBeLessThan(0.5);
}
const NOT_YOUR_TURN = /turno|turn/i;

describe('a card dragged up out of the hand', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    onPlay.mockClear();
    onPass.mockClear();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('is played past the line, without the long press, and waits where it was let go', async () => {
    const view = await mount();
    await lift(SEVEN, CLOTH);
    const at = pose(SEVEN);
    expect(at.y).toBeLessThan(-100);
    await letGo();
    expect(onPlay.mock.calls).toEqual([[[SEVEN.id]]]);
    await step(300);
    expect(pose(SEVEN).y).toBeCloseTo(at.y, 0);

    const left = HAND.filter((c) => c !== SEVEN);
    await view.rerender(
      table(
        state({
          players: [seat('player_0', left), seat('player_1', [card('K', 'spades')])],
          currentTurnIndex: 1,
          lastPlayedBy: 0,
          lastPlayedCombination: { type: 'single', cards: [SEVEN], rank: 7 } as never,
          lastMove: { seq: 1, kind: 'play', seat: 0 } as never,
        })
      )
    );
    await step(2500);
    expectWholeHand(left);
    expect(onPlay).toHaveBeenCalledTimes(1);
  });

  it('comes back when nobody takes it', async () => {
    await mount();
    await lift(SEVEN, CLOTH);
    await letGo();
    await step(4000);
    expectWholeHand();
  });

  it('comes back just as soon at a table that is drawn again and again meanwhile', async () => {
    const view = await mount();
    await lift(SEVEN, CLOTH);
    await letGo();
    for (let second = 0; second < 4; second++) {
      await view.rerender(table(state({ players: [seat('player_0', [...HAND]), { ...seat('player_1', [card('K', 'spades')]), name: `later ${second}` }] })));
      await step(1000);
    }
    expectWholeHand();
  });

  it('returns to its place short of the line', async () => {
    await mount();
    await lift(SEVEN, LOW);
    await letGo();
    await step(2000);
    expect(onPlay).not.toHaveBeenCalled();
    expect(order()).toEqual(HAND.map((c) => c.id));
    expectWholeHand();
  });

  it('returns when the system takes the gesture away', async () => {
    await mount();
    await lift(SEVEN, CLOTH);
    await letGo(true);
    await step(2000);
    expect(onPlay).not.toHaveBeenCalled();
    expectWholeHand();
  });

  it('takes the picked group with it, and leaves the group when it is not picked', async () => {
    await mount();
    await tap(FOUR);
    await tap(OTHER_FOUR);
    await lift(OTHER_FOUR, CLOTH);
    expect(screen.getAllByTestId('held-shadow')).toHaveLength(2);
    await letGo();
    expect(onPlay.mock.calls).toEqual([[[FOUR.id, OTHER_FOUR.id]]]);
    await step(4000);
    await lift(NINE, CLOTH);
    await letGo();
    expect(onPlay.mock.calls[1]).toEqual([[NINE.id]]);
  });

  it('is refused off turn and comes back', async () => {
    await mount(state({ currentTurnIndex: 1 }));
    await lift(SEVEN, CLOTH);
    await letGo();
    await step(100);
    expect(onPlay).not.toHaveBeenCalled();
    expect(screen.queryAllByText(NOT_YOUR_TURN).length).toBeGreaterThan(0);
    await step(2500);
    expectWholeHand();
  });

  it.each<[string, string, { before: () => Promise<void>; after: () => Promise<void> }, number]>([
    ['lifts', 'held as the turn arrives', { before: () => lift(NINE, LOW), after: async () => {} }, 0],
    [
      'lifts',
      'picked up in the turn by a finger that was down before it',
      { before: () => send('onTouchesDown', touch(strip(NINE))), after: () => goTo({ x: strip(NINE).x, y: strip(NINE).y - 20 }) },
      0,
    ],
    ['leaves', 'put back before the turn', { before: () => lift(NINE, LOW).then(() => letGo()).then(() => step(2500)), after: async () => {} }, 1],
  ])('%s a standing pass when %s', async (_, _when, { before, after }, passes) => {
    const trick: Partial<GameState> = {
      players: [seat('player_0', HAND), seat('player_1', [card('K', 'spades')]), seat('player_2', [card('K', 'clubs')])],
      lastPlayedBy: 2,
      lastPlayedCombination: { type: 'single', cards: [card('8', 'spades')], rank: 8 } as never,
    };
    const view = await mount(state({ ...trick, currentTurnIndex: 1 }));
    await act(async () => void fireEvent.press(screen.getByTestId('btn-passa', { includeHiddenElements: true })));
    await before();
    await view.rerender(table(state({ ...trick, lastMove: { seq: 1, kind: 'pass', seat: 1, closedTrick: false } })));
    await after();
    await step(3000);
    expect(onPass).toHaveBeenCalledTimes(passes);
  });

  it('is refused when it does not beat the table', async () => {
    const TEN = card('10', 'clubs');
    await mount(
      state({
        lastPlayedBy: 1,
        lastPlayedCombination: { type: 'single', cards: [TEN], rank: 10 } as never,
        lastMove: { seq: 1, kind: 'play', seat: 1 } as never,
      })
    );
    await lift(SEVEN, CLOTH);
    await letGo();
    await step(2500);
    expect(onPlay).not.toHaveBeenCalled();
    expectWholeHand();
  });

  it('is not played when the turn has ended under it', async () => {
    const view = await mount();
    await lift(SEVEN, CLOTH);
    await view.rerender(table(state({ currentTurnIndex: 1 })));
    await step(500);
    await letGo();
    await step(2500);
    expect(onPlay).not.toHaveBeenCalled();
    expectWholeHand();
  });

  it('leaves a whole hand when the hand changes under it, and the finger still down picks nothing else up', async () => {
    const view = await mount();
    await lift(SEVEN, CLOTH);
    const left = HAND.filter((c) => c !== NINE);
    await view.rerender(table(state({ players: [seat('player_0', left), seat('player_1', [card('K', 'spades')])] })));
    await step(300);
    await goTo({ x: 40, y: CLOTH });
    await letGo();
    await step(2500);
    expect(onPlay).not.toHaveBeenCalled();
    expectWholeHand(left);
  });

  it('is the card under the finger while the hand is still closing, though the row moves it on before the hold lifts it', async () => {
    const full = (['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'] as const).map((rank) => card(rank, 'clubs'));
    const [first, second] = full;
    const holds = (hand: Card[], turn: number) => state({ players: [seat('player_0', hand), seat('player_1', [card('K', 'spades')])], currentTurnIndex: turn });
    const view = await mount(holds(full, 0));
    const left = full.slice(0, -1);
    const painted = (c: Card) => {
      const { x, y } = strip(c);
      const { transform } = getAnimatedStyle(wrapper(c)) as unknown as { transform: Record<string, number>[] };
      return { x: x + transform[0].translateX, y: y + transform[1].translateY };
    };
    await view.rerender(table(holds(left, 1)));
    await step(32);
    const at = painted(first);
    expect(strip(first).x - at.x).toBeGreaterThan(8);
    await send('onTouchesDown', touch(at));
    await step(600);
    expect(painted(first).x).toBeCloseTo(strip(first).x, 0);
    await goTo({ x: at.x + 40, y: at.y });
    expect(screen.queryByTestId(`hand-held-${first.id}`)).not.toBeNull();
    await goTo({ x: at.x + 800, y: at.y });
    await letGo();
    await step(2500);
    expect(order()).toEqual([second, ...left.slice(2), first].map((c) => c.id));
  });

  it.each([['at rest', 600], ['while the hand grows', 64]])('hangs from the point of it that was pressed, %s', async (_, after) => {
    const view = await mount(state({ currentTurnIndex: 1 }));
    /** Its middle as drawn, and how large. */
    const drawn = () => {
      const node = screen.queryByTestId(`hand-held-${NINE.id}`) ?? wrapper(NINE);
      const b = StyleSheet.flatten(node.props.style) as { left: number; bottom: number; width: number; height: number };
      const { transform } = getAnimatedStyle(node) as unknown as { transform: Record<string, number>[] };
      return { x: b.left + b.width / 2 + transform[0].translateX, y: row().height - b.bottom - b.height / 2 + transform[1].translateY, s: transform[3].scaleX };
    };
    await view.rerender(table(state()));
    await step(after);
    const was = drawn();
    if (after < 100) expect(was.s).toBeLessThan(0.97);
    const at = { x: was.x + 8, y: was.y - 10 };
    await send('onTouchesDown', touch(at));
    await goTo({ x: at.x + 30, y: at.y + CLOTH });
    await step(1000);
    const { x, y } = drawn();
    expect(x - was.x).toBeCloseTo(30, 0);
    expect(y - was.y).toBeCloseTo(CLOTH - RISE, 0);
    await letGo();
  });

  it('grows under a finger that picks, at any moment of it, the card whose visible middle it is on', async () => {
    const full = (['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'] as const).map((r) => card(r, 'hearts'));
    const holds = (turn: number) => table(state({ players: [seat('player_0', full), seat('player_1', [card('K', 'spades')])], currentTurnIndex: turn }));
    const view = await render(holds(1));
    await step(3000);
    const edges = (c: Card) => {
      const b = StyleSheet.flatten(wrapper(c).props.style) as { left: number; bottom: number; width: number; height: number };
      const { transform } = getAnimatedStyle(wrapper(c)) as unknown as { transform: Record<string, number>[] };
      const [x, s] = [b.left + b.width / 2 + transform[0].translateX, transform[3].scaleX];
      return { left: x - (b.width * s) / 2, right: x + (b.width * s) / 2, y: row().height - b.bottom - b.height / 2 + transform[1].translateY, s };
    };
    const sizes: number[] = [];
    for (const ms of [16, 128, 240, 600]) for (const i of [0, 1, 11, 12]) {
      const c = full[i];
      await view.rerender(holds(1));
      await step(600);
      await view.rerender(holds(0));
      await step(ms);
      const { left, right, y, s } = edges(c);
      sizes.push(s);
      const at = { x: (left + (i === full.length - 1 ? right : edges(full[i + 1]).left)) / 2, y };
      const { config } = gesture().tap;
      const chosen = () => full.filter((h) => pose(h).y < -10).map((h) => h.id);
      await act(async () => (config.onBegin as (e: unknown) => void)(at));
      await act(async () => {
        (config.onActivate as (e: unknown) => void)(at);
        (config.onFinalize as (e: unknown) => void)(at);
      });
      await step(1000);
      expect([ms, chosen()]).toEqual([ms, [c.id]]);
      await tap(c);
      expect(chosen()).toEqual([]);
    }
    expect(new Set(sizes.map((s) => s.toFixed(2))).size).toBeGreaterThan(3);
  });

  it('held first, the picked group moves to one slot with its order kept', async () => {
    await mount(state({ currentTurnIndex: 1 }));
    await tap(FOUR);
    await tap(SEVEN);
    const from = strip(FOUR);
    await send('onTouchesDown', touch(from));
    await step(600);
    await goTo({ x: from.x + 40, y: from.y });
    await goTo({ x: from.x + 700, y: from.y });
    await letGo();
    await step(2500);
    expect(order()).toEqual([OTHER_FOUR, NINE, FOUR, SEVEN].map((c) => c.id));
    expectWholeHand();
    expect(onPlay).not.toHaveBeenCalled();
  });

  it('under reduced motion follows the finger without leaning, and is home at once', async () => {
    await setMotion('on');
    await mount();
    await lift(SEVEN, LOW);
    await send('onUpdate', { ...strip(SEVEN), y: -100, velocityX: 3000 });
    await step(100);
    const { transform } = getAnimatedStyle(wrapper(SEVEN)) as unknown as { transform: Record<string, string>[] };
    expect(parseFloat(transform[2].rotate)).toBeCloseTo(0, 5);
    await letGo(true);
    await step(48);
    expectWholeHand();
  });
});
