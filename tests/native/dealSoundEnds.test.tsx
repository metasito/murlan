import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { render } from '@testing-library/react-native';
import { DEAL_GATE_OFFSET_MS, dealEndMs } from '@/lib/timeline/dealTimeline';
import { frame, freshDeal, table } from './helpers/dealTable';
import { api, bootFeedback, ctxAt, effects, soundOf } from './helpers/feedback';

/** Longer than any deal, so that only the deal's own end can stop it. */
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

  it.each([2, 4])('at a table of %i, fades within 300 ms of the last card', async (seats) => {
    const deal = { ...freshDeal, players: freshDeal.players.slice(0, seats) };
    const r = await render(table(deal));
    for (let i = 0; i < 40 && effects().length === 0; i++) await frame();
    const [voice, ...others] = effects();
    expect([soundOf(voice), others]).toEqual(['deal', []]);
    expect(voice.buffer!.duration).toBe(SHUFFLE_S);
    const end = ctxAt(performance.now() + dealEndMs(deal.players.map((p) => p.hand.length), DEAL_GATE_OFFSET_MS)) + 0.016;
    expect(voice.stoppedAt).toBeGreaterThan(end - 0.1);
    expect(voice.stoppedAt).toBeLessThanOrEqual(end + 0.3);
    await r.unmount();
  });
});
