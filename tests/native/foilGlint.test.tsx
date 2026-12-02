// tests/native/foilGlint.test.tsx — a back drawn on its own glints from its baked sprite, following
// the lamp on the UI thread, so moving the lamp re-renders no card (#1465).
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import type { TestInstance } from 'test-renderer';
import { makeMutable, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { getAnimatedStyle } from './harness/animatedStyle';

import { CardView } from '@/components/CardView';
import { TABLE_AT_REST, type CardRect, type CardRects } from '@/components/table/cardRects';
import { foilGlint, type GlossLight } from '@/components/table/cardGloss';
import { CardTableProvider, useCardTableValue, type OwnedRects } from '@/components/table/useCardRects';
import { GLINT_STEPS } from '@/components/table/glintSteps';
import { CARD_BACK_IDS } from '@/lib/cosmetics';
import type { Card } from '@/lib/game/gameEngine';

const mockCardRenders = { n: 0 };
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

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

const at = { x: 0, y: 0 };
const places = { felt: { sx: 1, sy: 1, s: 1, kickAt: at, shakeAt: at }, pile: at, hand: at, handWindow: { x: 0, w: 0 }, seats: { top: at, left: at, right: at } };
const CARD: Card = { id: '3_spades', rank: '3', suit: 'spades', isJoker: false };
const backAt = (x: number, y: number, rot = 0): CardRect => ({ x, y, w: 40, h: 58, rot, back: true, lift: 0, glow: 0, seen: 1 });
const lightAt = (lx: number, ly: number, level = 1): GlossLight => ({ lx, ly, level, r: 1, t: 0 });
const owned = (id: string, r: CardRect) => makeMutable<CardRects>({ [id]: r }) as unknown as OwnedRects;

function Table({ light, still, children }: { light: SharedValue<GlossLight>; still?: SharedValue<GlossLight>; children: React.ReactNode }) {
  const value = useCardTableValue(places, useSharedValue(TABLE_AT_REST), light, still ?? light, useSharedValue(1));
  return <CardTableProvider value={value}>{children}</CardTableProvider>;
}

type Pose = { opacity?: number; transform?: Record<string, number | string>[] };
const pose = (n: TestInstance) => getAnimatedStyle(n as Parameters<typeof getAnimatedStyle>[0]) as Pose;
const opts = { includeHiddenElements: true };
const imageUris = (n: TestInstance) => n.queryAll((c) => c.type === 'Image').map((i) => (i.props.source as { testUri?: string }).testUri);

describe('the foil glint', () => {
  it.each(CARD_BACK_IDS)('glints the %s back from its own baked sprite, with no blend', async (id) => {
    await render(
      <Table light={makeMutable(lightAt(437, 140))}>
        <CardView card={CARD} faceDown backId={id} rectKey="fan:top:0" rects={owned('fan:top:0', backAt(437, 300))} />
      </Table>
    );
    const glint = screen.getByTestId('card-foil-glint', opts);
    expect(imageUris(glint)).toEqual(Array.from({ length: 1 + GLINT_STEPS }, () => expect.stringMatching(new RegExp(`glint_${id}\.webp$`))));
    expect(glint.queryAll((c) => StyleSheet.flatten(c.props.style)?.mixBlendMode !== undefined)).toHaveLength(0);
    const g = foilGlint(437, 300, 0, 40, 58, lightAt(437, 140));
    expect(pose(screen.getByTestId('card-foil-ink', opts)).opacity).toBeCloseTo(g.edge, 6);
    const steps = screen.getAllByTestId('card-foil-step', opts);
    const clear = steps.reduce((rest, n) => rest * (1 - (pose(n).opacity ?? 0)), 1);
    expect(1 - clear).toBeCloseTo(((g.peak - g.edge) / (1 - g.edge)) * (GLINT_STEPS - 0.5) / GLINT_STEPS, 6);
    expect(steps.map((n) => 1 - steps.slice(0, steps.indexOf(n) + 1).reduce((r, m) => r * (1 - (pose(m).opacity ?? 0)), 1))).toEqual(steps.map((_, k) => expect.closeTo(((g.peak - g.edge) / (1 - g.edge)) * (k + 0.5) / GLINT_STEPS, 6)));
  });

  it('costs a back no more host views than its sprite, band and each fade step with its sprite need', async () => {
    await render(
      <Table light={makeMutable(lightAt(437, 140))}>
        <CardView card={CARD} faceDown rectKey="fan:top:0" rects={owned('fan:top:0', backAt(437, 300))} />
      </Table>
    );
    const glint = screen.getByTestId('card-foil-glint', opts);
    expect(glint.queryAll((c) => typeof c.type === 'string').length).toBe(2 + 2 * GLINT_STEPS);
  });

  it('draws nothing on a face-up card or off the table', async () => {
    const view = await render(
      <Table light={makeMutable(lightAt(437, 140))}>
        <CardView card={CARD} rectKey="hand:3_spades" rects={owned('hand:3_spades', { ...backAt(437, 300), back: false })} />
      </Table>
    );
    expect(screen.queryAllByTestId('card-foil-glint', opts)).toHaveLength(0);
    await view.rerender(<CardView card={CARD} faceDown />);
    expect(screen.queryAllByTestId('card-foil-glint', opts)).toHaveLength(0);
  });

  it('follows the lamp and re-renders no card', async () => {
    const light = makeMutable(lightAt(437, 140));
    await render(
      <Table light={light}>
        <CardView card={CARD} faceDown rectKey="fan:top:0" rects={owned('fan:top:0', backAt(437, 40))} />
        <CardView card={CARD} faceDown rectKey="fan:left:0" rects={owned('fan:left:0', backAt(120, 200, 90))} />
      </Table>
    );
    const bandPoses = () => screen.getAllByTestId('card-foil-band', opts).map((n) => JSON.stringify(pose(n)));
    expect(bandPoses()).toHaveLength(2);
    const before = mockCardRenders.n;
    const seen = new Set<string>();
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        light.value = lightAt(200 + i * 50, 120 + (i % 3) * 60, 0.5 + i * 0.05);
        jest.advanceTimersByTime(16);
      });
      seen.add(bandPoses().join());
    }
    expect(seen.size).toBe(10);
    expect(mockCardRenders.n - before).toBe(0);
  });
});
