import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { renderApp, renderAppHook } from './harness/renderApp';
import { wire } from './harness/wire';

import type { TurnTimerConfig } from '@/components/turnTimerUi';
import type { WireGameState } from '@/shared/protocol';
import { useOnlineTurnClock } from '@/context/onlineGameHooks';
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

describe("the online turn clock's window", () => {
  it("is the server's milliseconds left, not its whole seconds, from a deadline sent on its own", async () => {
    const view = await mount();
    await view.socket().deliver('game:turn_deadline', { turnDeadlineMs: 1000, turnSecondsRemaining: 3, turnRemainingMs: 2_100 });
    expect(view.result.current.turnRemainingMs).toBe(2_100);
    await view.unmount();
  });

  it("is the server's milliseconds left from a state", async () => {
    const view = await mount();
    await view.socket().deliver('game:state', wire(state(), 0, { turnDeadlineMs: 1000, turnSecondsRemaining: 3, turnRemainingMs: 2_100 }), () => {});
    expect(view.result.current.turnRemainingMs).toBe(2_100);
    await view.unmount();
  });

  it('is the whole seconds from a server before protocol 23, which sends no milliseconds', async () => {
    const view = await mount();
    await view.socket().deliver('game:turn_deadline', { turnDeadlineMs: 1000, turnSecondsRemaining: 3 });
    expect(view.result.current.turnRemainingMs).toBe(3_000);
    await view.unmount();
  });

  it('never takes a state whose milliseconds are not a number', async () => {
    const view = await mount();
    const bad = { ...wire(state(), 0, { turnDeadlineMs: 1000, turnSecondsRemaining: 3 }), turnRemainingMs: '2100' } as unknown as WireGameState;
    await view.socket().deliver('game:state', bad, () => {});
    expect(view.result.current.turnRemainingMs).toBe(0);
    await view.unmount();
  });

  it('reaches the table as the countdown length in seconds', async () => {
    const view = await renderApp(
      <SafeAreaProvider initialMetrics={METRICS}>
        <OnlineGameScreen />
      </SafeAreaProvider>,
      BOOT
    );
    await view.socket().deliver('game:state', wire(state(), 0, { turnDeadlineMs: 1000, turnSecondsRemaining: 3, turnRemainingMs: 2_100 }), () => {});
    expect(mockTableProps.mock.calls.at(-1)![0].turnTimer).toMatchObject({ seconds: 2.1, resetKey: '1000' });
    await view.unmount();
  });
});
