import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { render } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';
import type { Card, Rank } from '@/lib/game/gameEngine';
import { handCardSize } from '@/components/cardFaceModel';
import { layoutHandRow } from '@/components/handLayout';
import { gesturesOf, storeOf } from './tapHelpers';

jest.mock('react-native-worklets', () => {
  const actual = jest.requireActual('react-native-worklets') as Record<string, unknown>;
  return { ...actual, scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args) };
});

const mockGesture: { current: Parameters<typeof gesturesOf>[0] | null } = { current: null };
jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual('react-native-gesture-handler') as Record<string, unknown>;
  return {
    ...actual,
    GestureDetector: ({ gesture, children }: { gesture: never; children: React.ReactNode }) => {
      mockGesture.current = gesture;
      return children;
    },
  };
});

const { StraightHand } = require('@/components/table/hand') as typeof import('@/components/table/hand');

const RANKS: Rank[] = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
const cards: Card[] = RANKS.map((rank) => ({ id: `${rank}_spades`, suit: 'spades', rank, isJoker: false }));
const ids = cards.map((c) => c.id);
const ROOM = 456;
const Y = 30;

/** Each card's strip middle, as the row lays it out for `availW`. */
function middles(availW: number): number[] {
  const { strips } = layoutHandRow({ ids, size: handCardSize(1, false, false), roomW: ROOM, availW, ceiling: Infinity });
  return strips.lefts.map((l, i) => l + strips.widths[i] / 2);
}

async function slide(availW: number, selected: string[], path: number[]) {
  const taps: string[] = [];
  const view = await render(
    <StraightHand
      ceiling={Infinity}
      cards={cards}
      store={storeOf(selected)}
      selection={{ shown: makeMutable(selected), tap: (id: string) => void taps.push(id) }}
      onActivate={() => {}}
      onReorder={() => {}}
      disabled={false}
      availW={availW}
      roomW={ROOM}
    />
  );
  const h = gesturesOf(mockGesture.current!).pan.config as Record<string, (e: unknown) => void>;
  const at = (x: number) => ({ handlerTag: 1, allTouches: [{ x, y: Y }] });
  h.onTouchesDown(at(path[0]));
  for (const x of path.slice(1)) h.onTouchesMove(at(x));
  h.onFinalize({});
  await view.unmount();
  return taps;
}

describe('a finger sliding along a hand that does not scroll', () => {
  it('picks every card it crosses, gives them back on the way back, and leaves those already picked', async () => {
    const mid = middles(600);
    const out = [ids[0], ids[1], ids[3], ids[4], ids[5]];
    expect(await slide(600, [ids[2]], mid.slice(0, 6))).toEqual(out);
    expect(await slide(600, [ids[2]], [...mid.slice(0, 6), ...mid.slice(0, 6).reverse()])).toEqual([...out, ids[5], ids[4], ids[3], ids[1]]);
  });

  it('puts back every card it crosses when the first was picked', async () => {
    const mid = middles(600);
    expect(await slide(600, [ids[0], ids[2]], mid.slice(0, 4))).toEqual([ids[0], ids[2]]);
  });

  it('picks the cards a fast move jumps over between two samples', async () => {
    const mid = middles(600);
    expect(await slide(600, [], [mid[0], mid[1], mid[4], mid[7]])).toEqual(ids.slice(0, 8));
  });

  it('is still a press below the drag slop', async () => {
    const mid = middles(600);
    expect(await slide(600, [], [mid[0], mid[0] + 4])).toEqual([]);
  });
});

describe('a finger sliding along a hand that scrolls', () => {
  it('moves the row and picks nothing', async () => {
    const mid = middles(200);
    expect(await slide(200, [], [mid[0], mid[0] + 60, mid[0] + 120])).toEqual([]);
  });
});
