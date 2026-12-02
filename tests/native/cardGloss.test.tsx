// tests/native/cardGloss.test.tsx — every card view on the table carries the lamp's gloss, read from its
// own rect and the lamp on the UI thread, so moving the lamp re-renders no card (#1260).
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import type { TestInstance } from 'test-renderer';
import { makeMutable, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { getAnimatedStyle } from './harness/animatedStyle';

import { CardView } from '@/components/CardView';
import { TABLE_AT_REST, type CardRect, type CardRects } from '@/components/table/cardRects';
import { GLOSS_FRAME_S, type GlossLight } from '@/components/table/cardGloss';
import type { Pool } from '@/components/table/lampRig';
import { NO_LANDING } from '@/components/table/useFlightClock';
import { useLampRig } from '@/components/table/useLampRig';
import { CardTableProvider, useCardRect, useCardTable, useCardTableValue, type OwnedRects } from '@/components/table/useCardRects';
import type { Card } from '@/lib/game/gameEngine';
import { frames } from './helpers/exchangeLegs';
import { throwPair } from './helpers/landing';
import { bootFeedback } from './helpers/feedback';

const mockCardRenders = { n: 0 };
const mockGlossRuns = { n: 0 };
jest.mock('@/components/table/cardGloss', () => {
  const actual = jest.requireActual('@/components/table/cardGloss') as typeof import('@/components/table/cardGloss');
  return {
    ...actual,
    cardGloss: (...args: Parameters<typeof actual.cardGloss>) => {
      mockGlossRuns.n += 1;
      return actual.cardGloss(...args);
    },
    glossSpot: (...args: Parameters<typeof actual.glossSpot>) => {
      mockGlossRuns.n += 1;
      return actual.glossSpot(...args);
    },
  };
});
jest.mock('@/lib/cosmetics', () => {
  const actual = jest.requireActual('@/lib/cosmetics') as typeof import('@/lib/cosmetics');
  return {
    ...actual,
    useCardBackId: () => {
      mockCardRenders.n += 1;
      return actual.useCardBackId();
    },
  };
});

type Pose = { opacity?: number; transform?: Record<string, number | string>[] };
const pose = (n: TestInstance) => getAnimatedStyle(n as Parameters<typeof getAnimatedStyle>[0]) as Pose;
const glossIn = (n: TestInstance) => n.queryAll((c) => c.props.testID === 'card-gloss-spot')[0];

beforeEach(async () => {
  jest.useFakeTimers();
  await bootFeedback();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('the lamp gloss on the table', () => {
  it('lights the seat backs from their fan, and leaves a face card one unbroken paper tone', async () => {
    const view = await throwPair(3);
    await frames(2000);
    const opts = { includeHiddenElements: true };
    const kinds = {
      hand: screen.queryAllByTestId(/^hand-card-/, opts)[0],
      seat: screen.queryAllByTestId('seat-back', opts)[0],
      pile: screen.queryAllByTestId('pile-card', opts)[0],
    };
    const lit = Object.fromEntries(Object.entries(kinds).map(([k, n]) => [k, n && glossIn(n) ? (pose(glossIn(n)).opacity ?? 0) > 0 : 'no gloss']));
    const fans = screen.queryAllByTestId('fan-gloss', opts).length;
    await view.unmount();
    expect(lit).toEqual({ hand: 'no gloss', seat: 'no gloss', pile: 'no gloss' });
    expect(fans).toBe(3);
  }, 120_000);
});

const at = { x: 0, y: 0 };
const places = { felt: { sx: 1, sy: 1, s: 1, kickAt: at, shakeAt: at }, pile: at, hand: at, handWindow: { x: 0, w: 0 }, seats: { top: at, left: at, right: at } };
const card = (id: string): Card => ({ id, rank: id.split('_')[0] as Card['rank'], suit: id.split('_')[1] as Card['suit'], isJoker: false });
const rectAt = (x: number, y: number): CardRect => ({ x, y, w: 58, h: 84, rot: 0, back: false, lift: 0, glow: 0, seen: 1 });

const lightAt = (lx: number, ly: number, level = 1): GlossLight => ({ lx, ly, level, r: 1, t: 0 });

function Table({ light, still, children }: { light: SharedValue<GlossLight>; still?: SharedValue<GlossLight>; children: React.ReactNode }) {
  const value = useCardTableValue(places, useSharedValue(TABLE_AT_REST), light, still ?? light, useSharedValue(1));
  return <CardTableProvider value={value}>{children}</CardTableProvider>;
}

function RiggedTable({ pool, children }: { pool: Pool; children: React.ReactNode }) {
  const rig = useLampRig({ pool, deal: undefined, width: 874, height: 402, landing: useSharedValue(NO_LANDING) });
  return <Table light={rig.glossLight} still={rig.stillLight}>{children}</Table>;
}

function Published({ id, x, faceDown }: { id: string; x: SharedValue<number>; faceDown?: boolean }) {
  const rects = useCardRect(useCardTable(), `hand:${id}`, true, [x], () => {
    'worklet';
    return rectAt(x.value, 330);
  });
  return <CardView card={card(id)} faceDown={faceDown} rectKey={`hand:${id}`} rects={rects} />;
}

const settle = () => act(async () => void jest.advanceTimersByTime(32));
const glossRunsOver = async (move: () => void) => {
  await settle();
  const before = mockGlossRuns.n;
  await act(async () => {
    move();
    jest.advanceTimersByTime(32);
  });
  return mockGlossRuns.n - before;
};

describe('another card moving', () => {
  it('re-runs only the moved card\'s gloss', async () => {
    const xs = [makeMutable(300), makeMutable(500)];
    await render(
      <Table light={makeMutable(lightAt(437, 140))}>
        <Published id="7_clubs" x={xs[0]} faceDown />
        <Published id="9_hearts" x={xs[1]} faceDown />
      </Table>
    );
    expect(await glossRunsOver(() => (xs[0].value = 340))).toBe(2);
  });
});

describe('an opponent\'s card back', () => {
  it('mounts the gloss, streak and foil layers', async () => {
    await render(
      <Table light={makeMutable(lightAt(437, 140))}>
        <CardView card={card('3_spades')} faceDown rectKey="fan:top:0" rects={makeMutable<CardRects>({ 'fan:top:0': { ...rectAt(437, 40), w: 40, h: 58, back: true } }) as unknown as OwnedRects} />
      </Table>
    );
    for (const id of ['card-gloss', 'card-gloss-spot', 'card-gloss-streak', 'card-foil-ink', 'card-foil-band']) {
      expect(screen.queryAllByTestId(id, { includeHiddenElements: true }).length).toBeGreaterThan(0);
    }
  });

  it('reads the still light, not the swaying one', async () => {
    const sway = makeMutable(lightAt(437, 140));
    const still = makeMutable(lightAt(300, 140));
    const fan = makeMutable<CardRects>({ 'fan:top:0': { ...rectAt(437, 40), w: 40, h: 58, back: true } }) as unknown as OwnedRects;
    await render(
      <Table light={sway} still={still}>
        <CardView card={card('3_spades')} faceDown rectKey="fan:top:0" rects={fan} />
      </Table>
    );
    const streak = () => JSON.stringify(pose(screen.getAllByTestId('card-gloss-streak', { includeHiddenElements: true })[0]));
    const at = streak();
    await act(async () => {
      sway.value = lightAt(457, 140);
      jest.advanceTimersByTime(16);
    });
    expect(streak()).toBe(at);
    await act(async () => {
      still.value = lightAt(320, 140);
      jest.advanceTimersByTime(16);
    });
    expect(streak()).not.toBe(at);
  });
});

describe('the lamp rig\'s still light', () => {
  function Rig({ pool, onRig }: { pool: Pool; onRig: (r: ReturnType<typeof useLampRig>) => void }) {
    onRig(useLampRig({ pool, deal: undefined, width: 874, height: 402, landing: useSharedValue(NO_LANDING) }));
    return null;
  }
  it('is written when the lamp\'s target moves, and never by a sway frame', async () => {
    let rig!: ReturnType<typeof useLampRig>;
    const view = await render(<Rig pool={[437, 200, 1]} onRig={(r) => (rig = r)} />);
    await act(async () => void jest.advanceTimersByTime(500));
    const writes: unknown[] = [];
    let last = rig.stillLight.value;
    const watch = async (ms: number) => {
      for (let i = 0; i < ms / 16; i++) {
        await act(async () => void jest.advanceTimersByTime(16));
        if (rig.stillLight.value !== last) writes.push((last = rig.stillLight.value));
      }
    };
    const swayed = rig.glossLight.value;
    await watch(2000);
    expect(rig.glossLight.value).not.toBe(swayed);
    expect(writes).toHaveLength(0);
    await view.rerender(<Rig pool={[150, 300, 1]} onRig={(r) => (rig = r)} />);
    await watch(3000);
    expect(writes.length).toBeGreaterThan(0);
    expect(Math.abs(rig.stillLight.value.lx - 150)).toBeLessThan(2);
  });
});

describe('moving the lamp', () => {
  const owned = (id: string, r: CardRect) => makeMutable<CardRects>({ [id]: r }) as unknown as OwnedRects;
  const threeCards = (
    <>
      <CardView card={card('7_clubs')} faceDown rectKey="hand:7_clubs" rects={owned('hand:7_clubs', rectAt(437, 330))} />
      <CardView card={card('3_spades')} faceDown rectKey="fan:top:0" rects={owned('fan:top:0', { ...rectAt(437, 40), w: 40, h: 58, back: true })} />
      <CardView card={card('9_hearts')} faceDown rectKey="pile:9_hearts" rects={owned('pile:9_hearts', { ...rectAt(437, 201), w: 52, h: 76, rot: 8 })} />
    </>
  );
  const glossPoses = () => screen.getAllByTestId('card-gloss-spot', { includeHiddenElements: true }).map((n) => JSON.stringify(pose(n)));

  it('moves every gloss and re-renders no card', async () => {
    const light = makeMutable(lightAt(437, 140));
    await render(<Table light={light}>{threeCards}</Table>);
    expect(glossPoses()).toHaveLength(3);
    const before = mockCardRenders.n;
    const seen = new Set<string>();
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        light.value = lightAt(200 + i * 50, 120 + (i % 3) * 60, 0.5 + i * 0.05);
        jest.advanceTimersByTime(16);
      });
      seen.add(glossPoses().join());
    }
    expect(seen.size).toBe(10);
    expect(mockCardRenders.n - before).toBe(0);
  });

  it('follows the rig\'s lamp to a new pool', async () => {
    const view = await render(<RiggedTable pool={[437, 180, 1]}>{threeCards}</RiggedTable>);
    await act(async () => void jest.advanceTimersByTime(3000));
    const resting = glossPoses();
    await view.rerender(<RiggedTable pool={[150, 300, 1]}>{threeCards}</RiggedTable>);
    await act(async () => void jest.advanceTimersByTime(3000));
    expect(glossPoses().map((p, i) => p === resting[i])).toEqual([false, false, false]);
  });

  it('poses each gloss at most once a gloss frame while the rig glides to a new pool', async () => {
    const view = await render(<RiggedTable pool={[437, 180, 1]}>{threeCards}</RiggedTable>);
    await act(async () => void jest.advanceTimersByTime(3000));
    const before = mockGlossRuns.n;
    await view.rerender(<RiggedTable pool={[150, 300, 1]}>{threeCards}</RiggedTable>);
    await act(async () => void jest.advanceTimersByTime(1000));
    const posesPerCard = (mockGlossRuns.n - before) / 6;
    expect(posesPerCard).toBeGreaterThan(10);
    expect(posesPerCard).toBeLessThanOrEqual(Math.ceil(1 / GLOSS_FRAME_S));
  });
});
