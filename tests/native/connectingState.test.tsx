// tests/native/connectingState.test.tsx — what the online game screen shows
// before any state has arrived.
//
// Four `room:spectate` refusals, and every rejoin failure, put the player on
// this screen with nothing to draw. It must still render: the error toast that
// explains why is further down the same tree, and a screen with no text and no
// control leaves the browser's back button as the only way out.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React, { useEffect } from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { useOnlineRoom } from '@/context/onlineGameHooks';
import { renderApp } from './harness/renderApp';
import { room } from './harness/wire';

import { en as locale } from '@/locales/en';

const mockDismissTo = jest.fn();

jest.mock('expo-router', () => ({
  router: { dismissTo: (...args: unknown[]) => mockDismissTo(...args), replace: jest.fn(), push: jest.fn(), back: jest.fn() },
}));

// Required, not imported: an import is hoisted above the mock functions the
// factories above close over, and expo-router's would capture an undefined one.
jest.mock('expo-router/react-navigation', () => ({ ...jest.requireActual<object>('expo-router/react-navigation'), usePreventRemove: () => {} }));

const mockWaitedIn = jest.fn();
jest.mock('@/components/RoomWait', () => {
  const real = jest.requireActual<typeof import('@/components/RoomWait')>('@/components/RoomWait');
  return { ...real, RoomWait: (props: Parameters<typeof real.RoomWait>[0]) => (mockWaitedIn(props.room), real.RoomWait(props)) };
});

// A browser tab's memory, which a phone has none of.
const tab = new Map<string, string>();
Object.assign(globalThis, { sessionStorage: { getItem: (key: string) => tab.get(key) ?? null, setItem: (key: string, value: string) => tab.set(key, value) } });

const OnlineGameScreen = (require('@/app/(online)/game') as { default: React.ComponentType })
  .default;

// A spectate the server has not answered: no state, and no rejoin failure to
// bounce off the screen either.
function Spectating() {
  const { spectateRoom } = useOnlineRoom();
  useEffect(() => spectateRoom('ABCDEF'), [spectateRoom]);
  return null;
}

const mount = () =>
  renderApp(
    <>
      <Spectating />
      <OnlineGameScreen />
    </>,
    { user: { id: 'u1', username: 'Ana' }, online: true, connected: true }
  );

const BACK_LABEL = locale['onlineGame.backToLobby'];

describe('the online table with no state yet', () => {
  beforeEach(() => {
    mockDismissTo.mockClear();
  });

  it('says what it is waiting for', async () => {
    const view = await mount();

    expect(view.getByText(locale['onlineGame.connecting'])).toBeTruthy();

    await view.unmount();
  });

  it('waits in the colour of the room the page was loaded again in', async () => {
    tab.clear();
    const user = { user: { id: 'u1', username: 'Ana' }, online: true, connected: true };
    const first = await renderApp(<OnlineGameScreen />, user);
    expect(mockWaitedIn).toHaveBeenLastCalledWith('online');
    await first.unmount();

    const watched = await mount();
    await watched.unmount();
    mockWaitedIn.mockClear();
    const again = await renderApp(<OnlineGameScreen />, user);
    expect(mockWaitedIn).toHaveBeenCalled();
    expect(new Set(mockWaitedIn.mock.calls.flat())).toEqual(new Set(['friends']));
    await again.unmount();
  });

  it('keeps the colour of the table being left, whatever an earlier one was', async () => {
    tab.set('murlan-table-room', 'friends');
    const view = await renderApp(<OnlineGameScreen />, { user: { id: 'u1', username: 'Ana' }, online: true, connected: true });
    await view.socket().deliver('room:state', room({ autoStart: true, players: [{ seatIndex: 0, userId: 'u1', username: 'Ana' }] }));
    expect(mockWaitedIn).toHaveBeenLastCalledWith('online');
    await fireEvent.press(view.getByRole('button', { name: BACK_LABEL }));
    await waitFor(() => expect(view.socket().sentAs('room:leave')).toHaveLength(1));
    expect(mockWaitedIn).toHaveBeenLastCalledWith('online');
    await view.unmount();
  });

  it('offers a back control a screen reader can reach', async () => {
    const view = await mount();

    const back = view.getByRole('button', { name: BACK_LABEL });
    expect(back).toBeTruthy();

    await view.unmount();
  });

  it('releases the table and returns to the lobby when it is pressed', async () => {
    const view = await mount();

    view.socket().reset();
    fireEvent.press(view.getByRole('button', { name: BACK_LABEL }));

    await waitFor(() => expect(view.socket().sentAs('room:unspectate')).toHaveLength(1));
    expect(mockDismissTo).toHaveBeenCalledWith('/(online)');

    await view.unmount();
  });
});
