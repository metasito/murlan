import { describe, it, expect, jest } from '@jest/globals';
import { renderAppHook } from './harness/renderApp';

import { useOnlineTable } from '@/context/onlineGameHooks';

const mockAutoPassed = jest.fn<(name: string) => void>();

jest.mock('@/lib/diagnostics', () => ({
  ...jest.requireActual<object>('@/lib/diagnostics'),
  turnLagAutoPassed: (name: string) => mockAutoPassed(name),
}));

describe('the turn chip lag sample', () => {
  it('is taken for the player an auto-pass notice names, and for no other notice', async () => {
    const view = await renderAppHook(() => useOnlineTable(), { user: { id: 'u1', username: 'Ana' }, online: true, connected: true });
    const notice = (code: string) => ({ type: 'afk', code, message: '', params: { username: 'Besi' } });
    await view.socket().deliver('game:notification', notice('PLAYER_AFK_AUTO_EXCHANGE'));
    await view.socket().deliver('game:notification', notice('PLAYER_AFK_AUTO_PASS'));
    expect(mockAutoPassed.mock.calls).toEqual([['Besi']]);
    await view.unmount();
  });
});
