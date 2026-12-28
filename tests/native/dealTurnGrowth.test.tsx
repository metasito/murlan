// tests/native/dealTurnGrowth.test.tsx — the landed hand grows into its turn size from where the deal drew it (#1432).
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { getAnimatedStyle } from './harness/animatedStyle';

import { HAND_SCALE, HAND_SCALE_ON_TURN } from '@/components/cardFaceModel';
import { type CardRect, type CardRects, type Felt } from '@/components/table/cardRects';
import { Motion } from '@/lib/theme';
import { bootFeedback } from './helpers/feedback';
import { advance, dealing, freshDeal, table } from './helpers/dealTurnTable';
import { setWindow } from './harness/env';

jest.mock('@/lib/e2eConfig', () =>
  (require('./helpers/e2eBuildMock') as typeof import('./helpers/e2eBuildMock')).e2eConfigAsBuilt()
);

/** The middle of a card's head: a landed card is drawn longer than a dealt one, down past the screen's edge. */
const head = ({ x, y, h, rot }: CardRect) => {
  const turn = (rot * Math.PI) / 180;
  const { s, sx, sy } = (globalThis as unknown as { murlanCardFelt: () => Felt }).murlanCardFelt();
  return { x: x + ((h / 2) * s * Math.sin(turn)) / sx, y: y - ((h / 2) * s * Math.cos(turn)) / sy };
};

describe('the landed cards grow into the turn size', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    ['a phone', 844, 390, false],
    ['the smallest phone, which holds a full deal whole', 568, 320, false],
  ])('on %s the landed cards grow from where they were drawn', async (_, width, height, scrolls) => {
    process.env.EXPO_PUBLIC_E2E_FAST = '1';
    await setWindow({ width, height, scale: 2, fontScale: 1 });
    const view = await render(table(freshDeal(), { width, height }));
    const registry = () => (globalThis as { murlanCardRects?: () => CardRects }).murlanCardRects?.() ?? {};
    const shiftOf = (style: unknown) => (style as { transform?: Record<string, number>[] } | null)?.transform?.[0]?.translateX ?? 0;
    const rowPan = () => {
      const [rest, pan] = [screen.queryByTestId('hand-rest'), screen.queryByTestId('hand-pan')];
      return (rest ? shiftOf(StyleSheet.flatten(rest.props.style)) : 0) + (pan ? shiftOf(getAnimatedStyle(pan)) : 0);
    };
    let [before, last]: CardRects[] = [{}, {}];
    for (let ms = 0; dealing() && ms < 3000; ms += 160) {
      [before, last] = [last, registry()];
      await advance(160);
    }
    const id = Object.keys(last).find((k) => k.startsWith('hand:') && Math.abs(last[k].x - before[k]?.x) < 0.01)!;
    expect(rowPan() < -1).toBe(scrolls);
    const landed = registry()[id];
    expect(head(landed).x).toBeCloseTo(head(last[id]).x, 0);
    expect(head(landed).y).toBeCloseTo(head(last[id]).y, 0);
    expect(landed.w).toBeCloseTo(last[id].w, 0);
    await advance(Motion.turnLight);
    await advance(Motion.handRise + 32);
    expect(registry()[id].w / last[id].w).toBeCloseTo(HAND_SCALE_ON_TURN / HAND_SCALE, 2);
    await view.unmount();
    delete process.env.EXPO_PUBLIC_E2E_FAST;
  });
});
