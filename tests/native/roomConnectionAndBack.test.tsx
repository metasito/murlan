// tests/native/roomConnectionAndBack.test.tsx — the waiting room while the
// socket is down, and every way off it. Start and the visibility switch send
// intents, so neither is live without a connection, and the screen says why.
// Back by any route asks the same question as the header's back button; the
// guard steps aside once the room is gone or a game exists, since the router
// moves away from the room then and a held guard would trap the player.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { BackHandler, Platform } from 'react-native';
import { fireEvent, act, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { setWindow } from './harness/env';
import { state } from '../support/game';
import { renderApp } from './harness/renderApp';
import { room, wire } from './harness/wire';
import { route } from './mocks/http';

import { en as locale } from '@/locales/en';

type Prevented = { data: { action: { type: string } } };
const mockGuard: { prevent: boolean | null; onPrevented: ((e: Prevented) => void) | null } = {
  prevent: null,
  onPrevented: null,
};
const POP: Prevented = { data: { action: { type: 'POP' } } };

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn(), dismissTo: jest.fn() },
}));

jest.mock('expo-router/react-navigation', () => ({
  ...jest.requireActual<object>('expo-router/react-navigation'),
  usePreventRemove: (prevent: boolean, onPrevented: (e: Prevented) => void) => {
    mockGuard.prevent = prevent;
    mockGuard.onPrevented = onPrevented;
  },
}));

const mockBrowserBack: { guards: (() => void)[]; active: boolean; onBack: (() => void) | undefined } = {
  guards: [],
  get active() {
    return this.guards.length > 0;
  },
  get onBack() {
    return this.guards[this.guards.length - 1];
  },
};
jest.mock('@/lib/browserBack', () => ({
  useBrowserBackGuard: (active: boolean, onBack: () => void) => {
    const { useEffect } = jest.requireActual<typeof React>('react');
    useEffect(() => {
      if (!active) return;
      mockBrowserBack.guards.push(onBack);
      return () => void mockBrowserBack.guards.splice(mockBrowserBack.guards.indexOf(onBack), 1);
    }, [active, onBack]);
  },
}));

const RoomScreen = (require('@/app/(online)/room') as { default: React.ComponentType }).default;


const START = locale['lobby.start'];
const FIND = locale['room.findPlayers'];
const forAnyone = () => fireEvent.press(screen.getByRole('radio', { name: locale['room.fill.anyone'] }));

let accounts = 0;
/** The host of a two-seat lobby, on an account of its own so its socket starts never connected. */
const mount = async ({ connected = true, alone = false }: { connected?: boolean; /** With the search for players on. */ alone?: boolean } = {}) => {
  const host = `host${++accounts}`;
  route('GET', '/api/friends', { body: [] });
  await setWindow({ width: 390, height: 844 });
  const view = await renderApp(<RoomScreen />, { user: { id: host, username: 'Ana' }, online: true, connected });
  await view.socket().deliver(
    'room:state',
    room({
      code: 'ABCDEF',
      hostUserId: host,
      visibility: alone ? 'public' : 'private',
      players: [
        { seatIndex: 0, userId: host, username: 'Ana' },
        ...(alone ? [] : [{ seatIndex: 1, userId: 'b', username: 'Besi' }]),
      ],
    })
  );
  return view;
};
type View = Awaited<ReturnType<typeof mount>>;
const left = (view: View) => view.socket().sentAs('room:leave').length;
/** The server telling the player, back on a new socket, that their room is gone. */
const goneAway = async (view: View) => {
  await view.socket().deliver('connect');
  await view.socket().deliver('room:error', { code: 'ROOM_NOT_FOUND', message: 'That room has closed.' });
};

beforeEach(() => {
  mockGuard.prevent = null;
  mockGuard.onPrevented = null;
  mockBrowserBack.guards.length = 0;
});

describe('the waiting room without a connection', () => {
  it('says it is connecting and holds the search for players', async () => {
    const view = await mount({ connected: false });
    await forAnyone();

    expect(screen.getByText(locale['onlineLobby.connecting'])).toBeTruthy();
    expect(screen.getByRole('button', { name: FIND })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: FIND }));
    expect(view.socket().sentAs('room:setVisibility')).toEqual([]);
    await view.unmount();
  });

  it('frees it once connected', async () => {
    const view = await mount();
    await forAnyone();

    expect(screen.queryByText(locale['onlineLobby.connecting'])).toBeNull();
    expect(screen.getByRole('button', { name: FIND })).not.toBeDisabled();
    await view.unmount();
  });
});

describe('back on the waiting room', () => {
  it('asks the leave question, and leaves only on confirm', async () => {
    const view = await mount();
    expect(mockGuard.prevent).toBe(true);

    await act(async () => mockGuard.onPrevented!(POP));
    await fireEvent.press(screen.getByLabelText(locale['common.cancel']));
    expect(left(view)).toBe(0);

    await act(async () => mockGuard.onPrevented!(POP));
    await fireEvent.press(screen.getByLabelText(locale['room.leaveConfirmConfirm']));
    expect(left(view)).toBe(1);
    await view.unmount();
  });

  it('asks nothing of a player who searches alone', async () => {
    const view = await mount({ alone: true });
    await act(async () => mockGuard.onPrevented!(POP));
    expect(screen.queryByLabelText(locale['room.leaveConfirmConfirm'])).toBeNull();
    expect(left(view)).toBe(1);
    await view.unmount();
  });

  it("answers the browser's back with the same question, under the same guard", async () => {
    const view = await mount();
    expect(mockBrowserBack.active).toBe(true);

    await act(async () => mockBrowserBack.onBack!());
    await fireEvent.press(screen.getByLabelText(locale['common.cancel']));
    expect(left(view)).toBe(0);

    await act(async () => mockBrowserBack.onBack!());
    await fireEvent.press(screen.getByLabelText(locale['room.leaveConfirmConfirm']));
    expect(left(view)).toBe(1);
    await view.unmount();
  });

  it('lets the router replace the room once a game exists or the room is gone', async () => {
    const dealt = await mount();
    await dealt.socket().deliver('game:state', wire(state(), 0), () => {});
    expect(mockGuard.prevent).toBe(false);
    // The room may still stand for its table: the browser's own back leads home, which offers the seat again.
    mockBrowserBack.onBack!();
    expect(router.dismissTo).toHaveBeenCalledWith('/');
    expect(left(dealt)).toBe(0);
    await dealt.unmount();

    const gone = await mount();
    expect(mockGuard.prevent).toBe(true);
    await goneAway(gone);
    expect(mockGuard.prevent).toBe(false);
    expect(mockBrowserBack.active).toBe(false);
    await gone.unmount();
  });

  it('asks nothing once the session moved to another device', async () => {
    const view = await mount();
    await view.socket().deliver('socket:error', { code: 'SESSION_REPLACED', message: 'x' });
    expect([mockGuard.prevent, mockBrowserBack.active]).toEqual([false, false]);
    await view.unmount();
  });

  it('answers the Android back button with the same question', async () => {
    const listeners: Parameters<typeof BackHandler.addEventListener>[1][] = [];
    const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      listeners.push(handler);
      return {
        remove: () => {
          listeners.splice(listeners.indexOf(handler), 1);
        },
      };
    });
    try {
      const view = await mount();
      if (Platform.OS !== 'android') {
        expect(listeners).toHaveLength(0);
        await view.unmount();
        return;
      }
      expect(listeners).toHaveLength(1);
      let handled: boolean | null | undefined;
      await act(async () => {
        handled = listeners[0]({ type: 'hardwareBackPress', timeStamp: 0 });
      });
      expect(handled).toBe(true);
      await fireEvent.press(screen.getByLabelText(locale['room.leaveConfirmConfirm']));
      expect(left(view)).toBe(1);

      await goneAway(view);
      expect(listeners).toHaveLength(0);
      await view.unmount();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('the room of a match already running', () => {
  it.each([
    ['its host, mid-round', 'in_progress', true],
    ['a guest, mid-round', 'in_progress', false],
    ['a guest, between rounds', 'finished', false],
  ] as const)('takes %s to the table, and waits for no host', async (_who, status, hosting) => {
    const view = await mount();
    const me = `host${accounts}`;
    const players = [
      { seatIndex: 0, userId: me, username: 'Ana' },
      { seatIndex: 1, userId: 'b', username: 'Besi' },
    ];
    await view.socket().deliver('room:state', room({ hostUserId: hosting ? me : 'b', status, players }));

    expect(screen.getByText(locale['room.toTheTable'])).toBeTruthy();
    expect(screen.queryByText(locale['room.waitingForHost'])).toBeNull();
    expect(screen.queryByRole('button', { name: START })).toBeNull();

    await act(async () => mockGuard.onPrevented!(POP));
    expect(screen.getByText(locale['onlineGame.quitConfirmNoPoints'])).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(locale['onlineGame.quitConfirmConfirm']));
    expect(left(view)).toBe(1);
    await view.unmount();
  });
});

describe("the room's places", () => {
  it('stand on one screen, with nothing to scroll to', async () => {
    const view = await mount();
    await setWindow({ width: 844, height: 390, fontScale: 1 });
    expect(view.container.queryAll((node) => node.type === 'RCTScrollView')).toHaveLength(0);
    expect(screen.getByRole('button', { name: locale['room.inviteFriendsTitle'] })).toBeTruthy();
    expect(screen.getAllByTestId(/^room-seat-\d$/).length).toBeGreaterThan(1);
    await view.unmount();
  });
});
