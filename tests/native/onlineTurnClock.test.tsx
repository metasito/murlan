import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { renderApp, renderAppHook } from './harness/renderApp';
import { roundOver, wire } from './harness/wire';

import type { TurnTimerConfig } from '@/components/turnTimerUi';
import type { WireGameState } from '@/shared/protocol';
import { useOnlineTable, useOnlineTurnClock } from '@/context/onlineGameHooks';
import { state } from '../support/game';

const mockTableProps = jest.fn<(props: { turnTimer?: TurnTimerConfig }) => void>();

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() },
}));
jest.mock('@/components/GameTable', () => ({
  GameTable: (props: { turnTimer?: TurnTimerConfig }) => {
    mockTableProps(props);
    return null;
  },
}));
jest.mock('expo-router/react-navigation', () => ({ ...jest.requireActual<object>('expo-router/react-navigation'), usePreventRemove: () => {} }));

const OnlineGameScreen = (require('@/app/(online)/game') as { default: React.ComponentType }).default;
const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const BOOT = { user: { id: 'u1', username: 'Ana' }, online: true, connected: true } as const;

const mount = () => renderAppHook(() => useOnlineTurnClock(), BOOT);
const mountScreen = () =>
  renderApp(
    <SafeAreaProvider initialMetrics={METRICS}>
      <OnlineGameScreen />
    </SafeAreaProvider>,
    BOOT
  );

const ORDER = { roomId: 'R1', epoch: 1 };

describe("the online turn clock's window", () => {
  it("is the server's milliseconds left, from a deadline sent on its own", async () => {
    const view = await mount();
    await view.socket().deliver('game:turn_deadline', { turnDeadlineMs: 1000, turnRemainingMs: 2_100, ...ORDER, seq: 0 });
    expect(view.result.current.turnRemainingMs).toBe(2_100);
    await view.unmount();
  });

  it("is the server's milliseconds left from a state", async () => {
    const view = await mount();
    await view.socket().deliver('game:state', wire(state(), 0, { turnDeadlineMs: 1000, turnRemainingMs: 2_100 }), () => {});
    expect(view.result.current.turnRemainingMs).toBe(2_100);
    await view.unmount();
  });

  it('never takes a state whose milliseconds are not a number', async () => {
    const view = await mount();
    const bad = { ...wire(state(), 0, { turnDeadlineMs: 1000 }), turnRemainingMs: '2100' } as unknown as WireGameState;
    await view.socket().deliver('game:state', bad, () => {});
    expect(view.result.current.turnRemainingMs).toBe(0);
    await view.unmount();
  });

  it('reaches the table as the countdown length in seconds', async () => {
    const view = await mountScreen();
    await view.socket().deliver('game:state', wire(state(), 0, { turnDeadlineMs: 1000, turnRemainingMs: 2_100 }), () => {});
    expect(mockTableProps.mock.calls.at(-1)![0].turnTimer).toMatchObject({ seconds: 2.1, resetKey: '1000' });
    await view.unmount();
  });

  it('keeps its window when a re-sync of the same deadline lands inside the same whole second', async () => {
    const view = await mountScreen();
    const dealt = wire(state(), 0, { turnDeadlineMs: 1000, turnRemainingMs: 2_900 });
    await view.socket().deliver('game:state', dealt, () => {});
    await view.socket().deliver('game:turn_deadline', { turnDeadlineMs: 1000, turnRemainingMs: 2_100, ...ORDER, seq: dealt.seq });
    expect(mockTableProps.mock.calls.at(-1)![0].turnTimer).toMatchObject({ seconds: 2.1, resetKey: '1000' });
    await view.unmount();
  });
});

describe("a turn clock's order", () => {
  const mountBoth = () => renderAppHook(() => ({ clock: useOnlineTurnClock(), table: useOnlineTable() }), BOOT);

  it('never takes the clock of a state built before the deadline it holds, though it takes the state', async () => {
    const view = await mountBoth();
    await view.socket().deliver('game:turn_deadline', { turnDeadlineMs: 2000, turnRemainingMs: 12_000, ...ORDER, seq: 5 });
    const older = wire(state({ passCount: 1 }), 0, { turnDeadlineMs: 1000, turnRemainingMs: 15_000, ...ORDER, seq: 5 });
    await view.socket().deliver('game:state', older, () => {});
    expect(view.result.current.table.gameState?.passCount).toBe(1);
    expect(view.result.current.clock).toEqual({ turnRemainingMs: 12_000, turnDeadlineMs: 2000 });

    const newer = wire(state(), 0, { turnDeadlineMs: 3000, turnRemainingMs: 29_500, ...ORDER, seq: 6 });
    await view.socket().deliver('game:state', newer, () => {});
    expect(view.result.current.clock).toEqual({ turnRemainingMs: 29_500, turnDeadlineMs: 3000 });
    await view.unmount();
  });

  it('never takes a deadline older than the state it already took', async () => {
    const view = await mountBoth();
    await view.socket().deliver('game:state', wire(state(), 0, { turnDeadlineMs: 3000, turnRemainingMs: 29_500, ...ORDER, seq: 6 }), () => {});
    await view.socket().deliver('game:turn_deadline', { turnDeadlineMs: 2000, turnRemainingMs: 12_000, ...ORDER, seq: 5 });
    expect(view.result.current.clock).toEqual({ turnRemainingMs: 29_500, turnDeadlineMs: 3000 });
    await view.unmount();
  });

  it('never takes a deadline older than the deadline it holds', async () => {
    const view = await mountBoth();
    await view.socket().deliver('game:turn_deadline', { turnDeadlineMs: 3000, turnRemainingMs: 20_000, ...ORDER, seq: 6 });
    await view.socket().deliver('game:turn_deadline', { turnDeadlineMs: 2000, turnRemainingMs: 12_000, ...ORDER, seq: 5 });
    expect(view.result.current.clock).toEqual({ turnRemainingMs: 20_000, turnDeadlineMs: 3000 });
    await view.unmount();
  });

  it('takes a deadline at the order of the state it took, which a rejoin re-arm sends', async () => {
    const view = await mountBoth();
    await view.socket().deliver('game:state', wire(state(), 0, { turnDeadlineMs: undefined, turnRemainingMs: 0, ...ORDER, seq: 5 }), () => {});
    await view.socket().deliver('game:turn_deadline', { turnDeadlineMs: 2000, turnRemainingMs: 12_000, ...ORDER, seq: 5 });
    expect(view.result.current.clock).toEqual({ turnRemainingMs: 12_000, turnDeadlineMs: 2000 });
    await view.unmount();
  });

  it('never takes a deadline from a table it is not at', async () => {
    const view = await mountBoth();
    await view.socket().deliver('game:state', wire(state(), 0, { turnDeadlineMs: 3000, turnRemainingMs: 29_500, ...ORDER, seq: 6 }), () => {});
    await view.socket().deliver('game:turn_deadline', { turnDeadlineMs: 9000, turnRemainingMs: 5_000, roomId: 'R0', epoch: 1, seq: 40 });
    expect(view.result.current.clock).toEqual({ turnRemainingMs: 29_500, turnDeadlineMs: 3000 });
    await view.unmount();
  });

  it('refuses a deadline that carries no order', async () => {
    const view = await mountBoth();
    await view.socket().deliver('game:turn_deadline', { turnDeadlineMs: 2000, turnRemainingMs: 12_000 } as never);
    expect(view.result.current.clock).toEqual({ turnRemainingMs: 0, turnDeadlineMs: undefined });
    await view.unmount();
  });
});

describe("the next-round vote's window", () => {
  const ENDED = state({ roundOver: true, finishingOrder: ['player_0', 'player_1', 'player_2', 'player_3'] });
  const ended = async () => {
    const view = await mountScreen();
    await view.socket().deliver('game:state', wire(ENDED, 0), () => {});
    await view.socket().deliver('game:round_over', roundOver(ENDED, { player_0: 3, player_1: 1, player_2: 0, player_3: 0 }));
    return view;
  };
  const voteDeadline = () => (mockTableProps.mock.calls.at(-1)![0] as { roundVote?: { deadline?: unknown } | null }).roundVote?.deadline;

  it("is the server's milliseconds left, not its whole seconds", async () => {
    const view = await ended();
    await view.socket().deliver('game:vote_state', { votes: [], total: 4, deadlineMs: 5000, remainingMs: 9_750 });
    expect(voteDeadline()).toEqual({ seconds: 9.75, resetKey: '5000' });
    await view.unmount();
  });

  it('is absent while no deadline is armed', async () => {
    const view = await ended();
    await view.socket().deliver('game:vote_state', { votes: [], total: 4 });
    expect(voteDeadline()).toBeUndefined();
    await view.unmount();
  });
});
