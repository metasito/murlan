// tests/native/straightClimbs.test.tsx — a straight is heard card by card on the way to its landing.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { render } from '@testing-library/react-native';
import { event, setSoundVolume } from '@/lib/device/feedback';
import type { Combination } from '@/lib/game/gameEngine';
import { Motion } from '@/lib/tokens';
import { ctxAt, bootFeedback, effects, settle, soundOf, sounds, startsOf, voiceGain } from './helpers/feedback';
import { card, PAIR, tableAfter } from './helpers/landing';
import { setMotion } from './harness/env';

const STRAIGHT: Combination = {
  type: 'straight',
  cards: [card('s5', '5', 'spades'), card('s6', '6', 'diamonds'), card('s7', '7', 'clubs'), card('s8', '8', 'clubs'), card('s9', '9', 'hearts')],
  strength: 9,
};
const STEP_S = Motion.nativeThrow.stagger / 1000;
const climb = () => effects().filter((n) => soundOf(n) === 'climb');

async function thrown(combo: Combination, catchUp = false) {
  const r = await render(tableAfter({ by: 3, combo, catchUp }));
  await settle(3000);
  await r.unmount();
}

describe('a straight', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('is heard as each card touches, each step a little higher and all of them under the landing', async () => {
    await thrown(STRAIGHT);
    const [landing] = effects().filter((n) => soundOf(n) === 'run');
    const steps = climb();
    expect(steps.map((n) => landing.startedAt! - n.startedAt!)).toEqual([4, 3, 2, 1].map((k) => expect.closeTo(k * STEP_S, 3)));
    const rates = steps.map((n) => n.playbackRate.value);
    expect(rates).toEqual(rates.toSorted((a, b) => a - b));
    expect(new Set(rates).size).toBe(steps.length);
    for (const n of steps) expect(voiceGain(n)).toBeLessThan(voiceGain(landing) / 2);
  });

  it('climbs no further than thirteen cards, the landing the last of them', async () => {
    const at = performance.now() + 1500;
    event([{ kind: 'landing', cards: 14, bomb: false, mine: false, grade: { height: 3, run: 3, cards: 14, suit: null }, stepMs: 60 }], at);
    await settle();
    expect(startsOf('runLong')).toEqual([expect.closeTo(ctxAt(at), 3)]);
    expect(startsOf('climb')).toEqual(Array.from({ length: 12 }, (_, i) => expect.closeTo(ctxAt(at - (12 - i) * 60), 3)));
  });

  it.each([
    ['another play', PAIR],
    ['a bomb of one suit in a row', { ...STRAIGHT, type: 'royal_straight' } as Combination],
  ])('%s does not climb', async (_, combo) => {
    await thrown(combo);
    expect(sounds().length).toBeGreaterThan(0);
    expect(climb()).toEqual([]);
  });

  it('is one knock while the table catches up, and under reduced motion', async () => {
    await thrown(STRAIGHT, true);
    await setMotion('on');
    await thrown(STRAIGHT);
    expect(startsOf('run')).toHaveLength(2);
    expect(climb()).toEqual([]);
  });

  it('is silent with the sound off', async () => {
    setSoundVolume(0);
    await thrown(STRAIGHT);
    expect(effects()).toEqual([]);
  });
});
