import { describe, it, expect } from '@jest/globals';
import { renderAppHook } from './harness/renderApp';
import { wire } from './harness/wire';

import { useOnlineTurnClock } from '@/context/onlineGameHooks';
import { state } from '../support/game';

const mount = () =>
  renderAppHook(() => useOnlineTurnClock(), { user: { id: 'u1', username: 'Ana' }, online: true, connected: true });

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
});
