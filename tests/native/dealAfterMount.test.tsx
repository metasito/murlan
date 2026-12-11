// tests/native/dealAfterMount.test.tsx — a later deal's clock reads zero only after the idle period that follows the commit mounting the hand, and never later than its hold (#1964).
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { makeMutable, type SharedValue } from 'react-native-reanimated';

const mockSeen: SharedValue<number>[] = [];
jest.mock('@/components/table/deal', () => {
  const actual = jest.requireActual<typeof import('@/components/table/deal')>('@/components/table/deal');
  return {
    ...actual,
    __esModule: true,
    DealFlights: (props: React.ComponentProps<typeof actual.DealFlights>) => {
      mockSeen.push(props.clock);
      return require('react').createElement(actual.DealFlights, props);
    },
  };
});

import { DealFlights } from '@/components/table/deal';
import { emptyRankTally } from '@/lib/game/gameEngine';
import { DEAL_GATE_OFFSET_MS, DEAL_HOLD_MARGIN_MS, dealEndMs, dealHoldMs } from '@/lib/timeline/dealTimeline';
import { FRAME_MS } from './helpers/frames';
import { Motion } from '@/lib/theme';
import { freshDeal, table } from './helpers/dealTable';
import { frames } from './helpers/exchangeLegs';
import { bootFeedback } from './helpers/feedback';

type Idle = (deadline: { didTimeout: boolean; timeRemaining: () => number }) => void;
const idle = new Map<number, Idle>();
let idleIds = 0;
const scope = globalThis as { requestIdleCallback?: unknown; cancelIdleCallback?: unknown };
const own = { request: scope.requestIdleCallback, cancel: scope.cancelIdleCallback };

const goIdle = () =>
  act(async () => {
    const due = [...idle.values()];
    idle.clear();
    for (const run of due) run({ didTimeout: false, timeRemaining: () => 50 });
  });

const midRound = { ...freshDeal, playedRanks: emptyRankTally().map((_, i) => (i === 0 ? 1 : 0)) };

describe('a later deal starts after the hand is on the table', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    mockSeen.length = 0;
    idle.clear();
    scope.requestIdleCallback = (run: Idle) => (idle.set(++idleIds, run), idleIds);
    scope.cancelIdleCallback = (id: number) => idle.delete(id);
    await bootFeedback();
  });
  afterEach(() => {
    scope.requestIdleCallback = own.request;
    scope.cancelIdleCallback = own.cancel;
    jest.useRealTimers();
  });

  it('holds its clock at -1 through the mount commit, its frames and a later commit, and starts on the frame after the idle period', async () => {
    const view = await render(table(midRound));
    await frames(160);
    expect(mockSeen).toEqual([]);

    await view.rerender(table(freshDeal));
    const clock = mockSeen.at(-1)!;
    expect(screen.queryAllByTestId('card-box').length).toBe(13);
    expect(clock.value).toBe(-1);

    await frames(160);
    expect(clock.value).toBe(-1);
    await view.rerender(table({ ...freshDeal }));
    await frames(48);
    expect(clock.value).toBe(-1);
    expect(idle.size).toBeGreaterThan(0);

    await goIdle();
    await frames(48);
    expect(clock.value).toBeGreaterThanOrEqual(0);
    expect(clock.value).toBeLessThan(100);
    await view.unmount();
  });

  it('starts once its hold has passed when no idle period ever comes', async () => {
    const clock = makeMutable(-1);
    const view = await render(<DealFlights cards={[]} scale={1} clock={clock} startMs={0} endMs={2_000} onStarted={() => {}} onLanded={() => {}} />);
    await frames(dealHoldMs(0) - 64);
    expect(clock.value).toBe(-1);
    await frames(128);
    expect(clock.value).toBeGreaterThanOrEqual(0);
    await view.unmount();
  });

  it('lands, held its whole wait, at least the hold margin before the server opens its deal gate', async () => {
    const endMs = dealEndMs([13, 13, 13, 13], 0);
    let landedAt = -1;
    const mountedAt = jest.now();
    const view = await render(
      <DealFlights cards={[]} scale={1} clock={makeMutable(-1)} startMs={0} endMs={endMs} onStarted={() => {}} onLanded={() => (landedAt = jest.now() - mountedAt)} />
    );
    const gate = DEAL_GATE_OFFSET_MS + endMs;
    await frames(gate + 160);
    expect(landedAt).toBeGreaterThan(0);
    expect(landedAt).toBeLessThanOrEqual(gate - DEAL_HOLD_MARGIN_MS + 2 * FRAME_MS);
    await view.unmount();
  });

  it('does not hold a deal behind the entry beat, which the server already waits out', async () => {
    const clock = makeMutable(-1);
    const view = await render(
      <DealFlights cards={[]} scale={1} clock={clock} startMs={Motion.duration.reveal} endMs={2_000} onStarted={() => {}} onLanded={() => {}} />
    );
    await frames(48);
    expect(clock.value).toBeGreaterThanOrEqual(0);
    await view.unmount();
  });
});
