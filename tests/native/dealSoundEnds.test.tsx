import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { render } from '@testing-library/react-native';
import { DEAL_GATE_OFFSET_MS, dealArrivalsMs } from '@/lib/timeline/dealTimeline';
import { frame, freshDeal, table } from './helpers/dealTable';
import { api, bootFeedback, ctxAt, effects, soundOf } from './helpers/feedback';

/** Longer than any shuffle, so that only the first card can stop it. */
const SHUFFLE_S = 10;

describe('the shuffle', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    api().durationS = SHUFFLE_S;
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([2, 4])('at a table of %i, fades as the first card comes down', async (seats) => {
    const deal = { ...freshDeal, players: freshDeal.players.slice(0, seats) };
    const r = await render(table(deal));
    for (let i = 0; i < 40 && effects().length === 0; i++) await frame();
    const [voice, ...others] = effects();
    expect([soundOf(voice), others]).toEqual(['deal', []]);
    expect(voice.buffer!.duration).toBe(SHUFFLE_S);
    const end = ctxAt(performance.now() + dealArrivalsMs(1, DEAL_GATE_OFFSET_MS, null, 13)[0]) + 0.016;
    expect(voice.stoppedAt).toBeGreaterThan(end - 0.1);
    expect(voice.stoppedAt).toBeLessThanOrEqual(end + 0.3);
    await r.unmount();
  });
});
