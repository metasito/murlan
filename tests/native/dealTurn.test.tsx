// tests/native/dealTurn.test.tsx — the viewer's turn is given when the deal lands, not from its first frame (#1432).
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { getAnimatedStyle } from './harness/animatedStyle';

import { HAND_SCALE, HAND_SCALE_ON_TURN } from '@/components/cardFaceModel';
import { Motion } from '@/lib/theme';
import { en } from '@/locales/en';
import { advance, dealing, freshDeal, table } from './helpers/dealTurnTable';
import { bootFeedback, haptics } from './helpers/feedback';
import { setMotion, setWindow } from './harness/env';

const WINDOW = { width: 844, height: 390, scale: 2, fontScale: 1 };
const HIDDEN_TOO = { includeHiddenElements: true };

const chipSays = (key: keyof typeof en) => within(screen.getByTestId('game-hud-stack')).queryByLabelText(en[key], HIDDEN_TOO) !== null;
/** Whether "your turn" is being said on the cloth. */
const wordShows = () => Number((getAnimatedStyle(within(screen.getByTestId('your-turn', HIDDEN_TOO)).getByText(en['gameShared.yourTurn'], HIDDEN_TOO).parent!) as { opacity?: number }).opacity) > 0;
const giocaIsGiven = () => screen.queryByTestId('gioca-slot', HIDDEN_TOO)?.props.pointerEvents !== 'none' && screen.queryByTestId('btn-gioca', HIDDEN_TOO) !== null;
const handCardScale = () => {
  const [card] = screen.getAllByTestId(/^hand-card-/, HIDDEN_TOO);
  const { transform = [] } = getAnimatedStyle(card) as { transform?: Record<string, number>[] };
  return transform.find((t) => 'scaleX' in t)?.scaleX ?? 1;
};
/** As drawn. */
const handCardW = () => {
  const [card] = screen.getAllByTestId(/^hand-card-/, HIDDEN_TOO);
  return (StyleSheet.flatten(card.props.style).width as number) * handCardScale();
};
const tableSays = (key: keyof typeof en) => JSON.stringify(screen.toJSON()).includes(en[key]);

beforeEach(() => setWindow(WINDOW));

describe("the viewer's turn waits for the deal to land", () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows no turn while the cards fly, and gives it once they land', async () => {
    const view = await render(table(freshDeal()));
    await advance(400);
    expect(dealing()).toBe(true);
    expect(chipSays('gameTable.a11yYourTurn')).toBe(false);
    expect(wordShows()).toBe(false);
    expect(giocaIsGiven()).toBe(false);
    expect(chipSays('gameTable.a11yDealing')).toBe(true);
    expect(tableSays('gameTable.a11yYourTurn')).toBe(false);
    expect(JSON.stringify(screen.toJSON())).not.toContain(en['gameTable.a11yTurnOf'].replace('{{name}}', 'P0'));
    expect(haptics()).not.toContain('impactLight');

    for (let ms = 0; dealing() && ms < 3000; ms += 160) await advance(160);
    expect(dealing()).toBe(false);
    const landedW = handCardW();
    expect(chipSays('gameTable.a11yYourTurn')).toBe(true);
    expect(tableSays('gameTable.a11yYourTurn')).toBe(true);
    await advance(0);
    expect(haptics()).toContain('impactLight');
    await advance(16);
    expect(giocaIsGiven()).toBe(true);
    expect(handCardScale()).toBeLessThan(0.95);
    await advance(152);
    expect(wordShows()).toBe(true);
    await advance(Motion.turnLight);
    await advance(Motion.handRise + 32);
    expect(handCardW() / landedW).toBeCloseTo(HAND_SCALE_ON_TURN / HAND_SCALE, 2);
    expect(handCardScale()).toBeCloseTo(1, 2);
    await view.unmount();
  });

  it('with reduce motion on, the fan takes its turn size without travelling', async () => {
    await setMotion('on');
    const state = { ...freshDeal(), currentTurnIndex: 1 };
    const view = await render(table(state));
    for (let ms = 0; dealing() && ms < 3000; ms += 160) await advance(160);
    const waitingW = handCardW();
    await view.rerender(table({ ...state, currentTurnIndex: 0 }));
    await advance(16);
    expect(handCardW() / waitingW).toBeCloseTo(HAND_SCALE_ON_TURN / HAND_SCALE, 2);
    expect(handCardScale()).toBeCloseTo(1, 2);
    await view.unmount();
  });
});
