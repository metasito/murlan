// tests/native/matchOutcomeEdges.test.tsx — a drawn match, a match decided mid-flight, and reduced motion, on the felt (#1423).
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';
import { bootFeedback, haptics, settle } from './helpers/feedback';
import { CASES, DRAWS, closeMatch, table } from './helpers/closeMatch';
import { setMotion } from './harness/env';

describe("a match's outcome on the felt, at its edges", () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it.each(DRAWS)('$name: a co-winner gets neither the win nor the loss', async (c) => {
    const { r, stingOutcomes, taps } = await closeMatch(c);
    expect(stingOutcomes).toEqual(['draw']);
    expect(taps).toEqual(['impactMedium']);
    await r.unmount();
  });

  // Online, the scores and `matchOver` come after the state that ends the round.
  it('the match decided while the viewer\'s last card flies: its landing still pulses nothing of its own', async () => {
    const c = CASES[1];
    const r = await render(table(c, false));
    await settle(2000);
    await bootFeedback();
    const tapsBefore = haptics().length;
    await act(async () => r.rerender(table(c, true, false)));
    await act(async () => {
      jest.advanceTimersByTime(16);
    });
    await act(async () => r.rerender(table(c, true, true)));
    await settle(1500);
    expect(haptics().slice(tapsBefore)).toEqual(['impactMedium', 'notificationSuccess']);
    await r.unmount();
  });

  it.each([CASES[0], CASES[3]])('$name under reduced motion: the sting still plays, at most 300 ms after the landing', async (c) => {
    await setMotion('on');
    const { r, landed, stings } = await closeMatch(c);
    expect(stings).toHaveLength(1);
    expect(stings[0] - landed).toBeLessThanOrEqual(300);
    expect(stings[0] - landed).toBeGreaterThan(0);
    await r.unmount();
  });
});
