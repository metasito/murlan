// tests/native/matchOutcomeOnTheFelt.test.tsx — a match's sting and taps, through GameTable's own wiring (#1423).
// The draw, the online order and reduced motion are in matchOutcomeEdges.test.tsx.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { bootFeedback } from './helpers/feedback';
import { CASES, closeMatch } from './helpers/closeMatch';

describe("a match's outcome on the felt", () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  // One close per case, every assertion on it: each close costs a full table render.
  it.each(CASES)('$name', async (c) => {
    const { r, landed, stings, stingOutcomes, taps } = await closeMatch(c);

    // the sting is placed 300 ms after the last card lands
    expect(stings).toEqual([landed + 300]);
    expect(stingOutcomes).toEqual([c.outcome]);
    // one medium tap on the contact, then the outcome's, and no landing pulse of its own
    expect(taps).toEqual(['impactMedium', c.outcome === 'won' ? 'notificationSuccess' : 'notificationWarning']);
    await r.unmount();
  });
});
