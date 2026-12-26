// tests/native/landingOnContact.test.tsx — the landing's effects and haptic start on the frame the
// flight clock brings every card within 1 pt of its slot, read off the drawn transforms.
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { act } from '@testing-library/react-native';

const mockTraceOnset = jest.fn();

jest.mock('@/components/table/useLandingReaction', () => (require('./helpers/landingLog') as typeof import('./helpers/landingLog')).recording());
jest.mock('@/lib/e2eTrace', () => ({
  traceOnset: (...args: unknown[]) => mockTraceOnset(...args),
  useTraceSource: () => {},
}));
import { landings } from './helpers/landingLog';
import { bootFeedback, haptics } from './helpers/feedback';
import { frameOfFirst, throwPair } from './helpers/landing';
import { setMotion } from './harness/env';

const traced = () => mockTraceOnset.mock.calls.filter(([kind, name]) => kind === 'moment' && name === 'landing');

describe('the landing on the contact frame', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    landings.length = 0;
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('lands on the first frame every card is within 1 pt of its slot, not before', async () => {
    const view = await throwPair();
    const { frame, drawn } = await frameOfFirst(view, () => landings.length > 0);
    expect(drawn[frame]).toBeLessThanOrEqual(1);
    expect(drawn[frame - 1]).toBeGreaterThan(1);
    await view.unmount();
  });

  it("starts the viewer's own landing haptic on the contact frame, not before", async () => {
    const view = await throwPair(0);
    const { frame, drawn } = await frameOfFirst(view, () => haptics().length > 0);
    expect(drawn[frame]).toBeLessThanOrEqual(1);
    expect(drawn[frame - 1]).toBeGreaterThan(1);
    expect(haptics()).toEqual(['impactMedium']);
    await view.unmount();
  });

  it('under reduced motion the landing is made and traced on the first frame', async () => {
    await setMotion('on');
    const view = await throwPair();
    await act(async () => {
      jest.advanceTimersByTime(16);
    });
    expect([traced().length, landings.length]).toEqual([1, 1]);
    await view.unmount();
  });
});
