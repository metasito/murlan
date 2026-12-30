// tests/native/sessionReplaced.test.tsx — what the client does when the server
// says the account moved.
//
// SocketProvider retries every socket the server closes within seconds. On SESSION_REPLACED that retry would
// evict whichever session just took the account, which would evict this one
// back, for as long as both are open. Stopping the reconnection is the whole
// point of the code, and a terminal state the player can act on is what
// replaces it.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React, { useEffect } from 'react';
import { useSessionReplaced } from '@/context/SocketContext';
import { Text } from 'react-native';
import { act, fireEvent } from '@testing-library/react-native';
import { en as locale } from '@/locales/en';

import type { ServerPayload } from '@/shared/protocol';
import { renderApp } from './harness/renderApp';
import { lastSocket } from './mocks/socketIo';

function OnlineScreen() {
  const { leaveWith } = useSessionReplaced();
  useEffect(() => {
    leaveWith(() => {});
    return () => leaveWith(null);
  }, [leaveWith]);
  return <Text>child</Text>;
}

const mount = (screen = <OnlineScreen />) => renderApp(screen, { user: { id: 'u1', username: 'Ana' }, connected: true });

const fireSocketError = async (payload: ServerPayload) => {
  await act(async () => {
    lastSocket().serverEmit('socket:error', payload);
  });
};

const REPLACED = {
  code: 'SESSION_REPLACED',
  message: 'Il tuo account è stato aperto altrove. Questa sessione è stata chiusa.',
};

describe('SESSION_REPLACED', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('stops reconnecting instead of trading the account back', async () => {
    const view = await mount();

    await fireSocketError(REPLACED);
    expect(lastSocket().disconnect).toHaveBeenCalledTimes(1);

    // The close that follows on the wire, and a failure of any attempt still out.
    await act(async () => {
      lastSocket().drop('io server disconnect');
      lastSocket().refuse(new Error('websocket error'));
      jest.advanceTimersByTime(60_000);
    });
    expect(lastSocket().connect).not.toHaveBeenCalled();

    await act(async () => {
      view.unmount();
    });
  });

  it('states what happened, over the online screen the player was on', async () => {
    const view = await mount();

    expect(view.queryByText(locale['sessionReplaced.title'])).toBeNull();

    await fireSocketError(REPLACED);
    expect(view.getByText(locale['sessionReplaced.title'])).toBeTruthy();
    expect(view.getByText(locale['server.SESSION_REPLACED'])).toBeTruthy();

    await act(async () => {
      view.unmount();
    });
  });

  it('says nothing over a screen that needs no server, and still stops reconnecting', async () => {
    const view = await mount(<Text>bots</Text>);
    await fireSocketError(REPLACED);
    expect(view.queryByText(locale['sessionReplaced.title'])).toBeNull();
    await act(async () => {
      lastSocket().drop('io server disconnect');
      jest.advanceTimersByTime(60_000);
    });
    expect(lastSocket().connect).not.toHaveBeenCalled();
    await act(async () => {
      view.unmount();
    });
  });

  it('takes the account back only when the player asks for it', async () => {
    const view = await mount();
    await fireSocketError(REPLACED);

    await act(async () => {
      fireEvent.press(view.getByLabelText(locale['sessionReplaced.reconnect']));
    });

    expect(lastSocket().connect).toHaveBeenCalledTimes(1);
    expect(view.queryByText(locale['sessionReplaced.title'])).toBeNull();

    await act(async () => {
      view.unmount();
    });
  });

  it('leaves any other socket:error to the notification banner', async () => {
    const view = await mount();

    await fireSocketError({ code: 'RATE_LIMITED', message: 'Troppe richieste, rallenta.' });
    expect(lastSocket().disconnect).not.toHaveBeenCalled();
    expect(view.queryByText(locale['sessionReplaced.title'])).toBeNull();

    await act(async () => {
      view.unmount();
    });
  });
});
