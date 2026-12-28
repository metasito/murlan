// Every landing the table reacted to, in order: a file mocks `useLandingReaction` with `recording()` and reads `landings`.
import { jest } from '@jest/globals';
import type * as Reaction from '@/components/table/useLandingReaction';
import type { LandingSignal } from '@/components/table/useFlightClock';

export const landings: LandingSignal[] = [];

export function recording(): typeof Reaction {
  const actual = jest.requireActual<typeof Reaction>('@/components/table/useLandingReaction');
  return {
    ...actual,
    useLandingReaction: (signal, react) =>
      actual.useLandingReaction(signal, (l) => {
        if (!landings.some(({ seq }) => seq === l.seq)) landings.push({ ...l });
        react(l);
      }),
  };
}
