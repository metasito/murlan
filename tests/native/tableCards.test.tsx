// tests/native/tableCards.test.tsx — every card the table draws is in the registry under its owner's scope,
// at rest, mid-throw, mid-deal and mid-exchange (#1259 plan 4, task 11).
import { describe, it, expect, jest, beforeAll, beforeEach, afterEach, afterAll } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from './harness/animatedStyle';

import { CARD_SCOPES, type CardRects } from '@/components/table/cardRects';
import { dealCards } from '@/lib/game/gameEngine';
import { FLYING, THROW, cardTable, pairThrownBy3, runScenario, type Scenario } from './helpers/cardScenarios';
import { frames } from './helpers/exchangeLegs';
import { setWindow } from './harness/env';
import { bootFeedback } from './helpers/feedback';

jest.mock('@/lib/e2eConfig', () =>
  (require('./helpers/e2eBuildMock') as typeof import('./helpers/e2eBuildMock')).e2eConfigAsBuilt()
);

const HIDDEN = { includeHiddenElements: true };
const registered = new Set<string>();

const registry = (): CardRects => (globalThis as { murlanCardRects?: () => CardRects }).murlanCardRects?.() ?? {};
function scoped(scope: string): string[] {
  const keys = Object.keys(registry()).filter((k) => k.startsWith(`${scope}:`));
  if (keys.length > 0) registered.add(scope);
  return keys.sort();
}
const opacity = (node: Parameters<typeof getAnimatedStyle>[0]) => (getAnimatedStyle(node) as { opacity?: number }).opacity ?? 1;
const shown = (testID: string | RegExp) => screen.queryAllByTestId(testID, HIDDEN).filter((n) => opacity(n) > 0);
const handDrawn = () => shown(/^hand-card-/).map((n) => `hand:${String(n.props.testID).slice('hand-card-'.length)}`).sort();

function expectExactlyDrawn() {
  expect(scoped('hand')).toEqual(handDrawn());
  expect(scoped('fan')).toHaveLength(screen.queryAllByTestId('seat-back', HIDDEN).length);
  expect(scoped('deal')).toHaveLength(shown('dealt-back').length);
  expect(scoped('leg')).toHaveLength(shown(/^exchange-(flier|joker)-/).length);
  expect(Object.keys(registry()).every((k) => CARD_SCOPES.some((s) => k.startsWith(`${s}:`)))).toBe(true);
}

beforeAll(() => {
  process.env.EXPO_PUBLIC_E2E_FAST = '1';
});
afterAll(() => {
  delete process.env.EXPO_PUBLIC_E2E_FAST;
  expect([...registered].sort()).toEqual([...CARD_SCOPES].sort());
});
beforeEach(async () => {
  jest.useFakeTimers();
  await bootFeedback();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('a card on the table', () => {
  it.each<Scenario>(['throw', 'deal', 'exchange'])('is registered exactly as drawn through a %s', async (scenario) => {
    let peak = 0;
    await setWindow({ width: 1180, height: 820 });
    await runScenario(scenario, (t) => {
      expectExactlyDrawn();
      peak = Math.max(peak, scoped(FLYING[scenario]).length);
      if (scenario !== 'throw' || (t !== THROW.air && t !== THROW.rest)) return;
      expect(scoped('pile')).toEqual(['pile:a', 'pile:b']);
      if (t === THROW.air) {
        expect(scoped('hand').length).toBeGreaterThan(0);
        expect(scoped('fan').length).toBeGreaterThan(0);
      }
    });
    expect(peak).toBeGreaterThan(0);
    await frames(32);
    expect(registry()).toEqual({});
  }, 120_000);

  it("lights the pile's cards through a going-out catch, and not through a play that leaves cards in hand", async () => {
    const lit = (): number => Math.max(0, ...scoped('pile').map((k) => registry()[k].glow));
    let caught = 0;
    await runScenario('goingOut', () => {
      caught = Math.max(caught, lit());
    });
    let kept = 0;
    const view = await render(cardTable(pairThrownBy3(dealCards(4).hands, false)));
    await frames(3000, () => {
      kept = Math.max(kept, lit());
    });
    await view.unmount();
    expect(caught).toBeGreaterThan(0.5);
    expect(kept).toBe(0);
  }, 120_000);
});
