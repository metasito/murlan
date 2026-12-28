// tests/native/quickmatchUndelivered.test.tsx — a search that never left the device is not a search.
//
// The screen shows "searching" as the request goes out. Sent with no connection and given up on
// before one came, it never reached the server, so the screen goes back to the modes. An ack that
// merely timed out on a live connection may answer a request the server already seated, so the
// search stands, and Cancel is the way out.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { setWindow } from './harness/env';
import { renderApp } from './harness/renderApp';
import { route } from './mocks/http';
import type { FakeSocket } from './mocks/socketIo';
import { INTENT_ACK_TIMEOUT_MS } from '@/lib/sendIntent';
import { Reading } from '@/lib/theme';
import { en } from '@/locales/en';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() },
  useNavigation: () => ({ getParent: () => null, goBack: () => {} }),
}));

const QuickmatchScreen = (require('@/app/(online)/quickmatch') as { default: React.ComponentType }).default;

let socket: () => FakeSocket;

const mount = async () => {
  route('GET', '/api/friends', { body: [] });
  await setWindow({ width: 390, height: 844 });
  const view = await renderApp(<QuickmatchScreen />, { user: { id: 'u1', username: 'Ana' }, online: true, connected: true });
  socket = view.socket;
  return view;
};

const ONE_VS_ONE = en['quickmatch.mode2Label'];
const pickOneVsOne = async () => {
  await act(async () => void fireEvent.press(screen.getByRole('radio', { name: ONE_VS_ONE })));
  await act(async () => void fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${en['quickmatch.start']}`) })));
};
const giveUp = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(INTENT_ACK_TIMEOUT_MS);
  });
const searching = () => screen.queryByText(en['quickmatch.searching']) !== null;
const selecting = () => screen.queryByRole('radio', { name: ONE_VS_ONE }) !== null;

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('a quickmatch request', () => {
  it('sent with no connection, and none by the time it is given up on, drops the player back to the modes', async () => {
    const view = await mount();
    await act(async () => socket().drop('transport close'));
    await pickOneVsOne();
    expect(socket().sentAs('room:quickmatch')).toHaveLength(1);
    expect(searching()).toBe(true);

    await giveUp();
    expect(searching()).toBe(false);
    expect(selecting()).toBe(true);
    await act(async () => view.unmount());
  });

  it('sent on a live connection but never acknowledged keeps searching: the server may have seated the player', async () => {
    const view = await mount();
    await pickOneVsOne();

    await giveUp();
    expect(socket().acks.filter((ack) => ack.event === 'room:quickmatch' && ack.settled)).toHaveLength(1);
    expect(searching()).toBe(true);
    await act(async () => view.unmount());
  });

  it('says one thing at a time: once the server is known not to answer, not that players are looked for', async () => {
    const view = await mount();
    await act(async () => socket().drop('transport close'));
    const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
    await pass(Reading.notice - 100);
    await pickOneVsOne();
    expect(searching()).toBe(true);
    await pass(200);
    expect(screen.getByRole('alert')).toHaveTextContent(en['home.serverSilent']);
    expect(searching()).toBe(false);
    expect(screen.getByRole('button', { name: en['common.cancel'] })).toBeTruthy();
    await act(async () => view.unmount());
  });

  it('is not offered past a server that does not answer: that is said, and asked anew', async () => {
    const view = await mount();
    await act(async () => socket().drop('transport close'));
    expect(screen.queryByText(en['home.serverSilent'])).toBeNull();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(Reading.notice);
    });
    expect(screen.getByRole('alert')).toHaveTextContent(en['home.serverSilent']);
    const again = screen.getByRole('button', { name: en['common.retry'] });
    await act(async () => void fireEvent.press(again));
    await giveUp();
    // No search without end: the line says what is wrong, and the key is there again.
    expect(searching()).toBe(false);
    expect(screen.getByRole('alert')).toHaveTextContent(en['home.serverSilent']);
    await act(async () => view.unmount());
  });

  it('is not called off by the second of two quick taps on its own key, and is by a later one', async () => {
    const view = await mount();
    socket().answering = { ok: true };
    await pickOneVsOne();
    const cancel = () => act(async () => void fireEvent.press(screen.getByRole('button', { name: en['common.cancel'] })));
    await cancel();
    expect(searching()).toBe(true);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(400);
    });
    await cancel();
    expect(searching()).toBe(false);
    await act(async () => view.unmount());
  });

  it('that the server heard keeps searching', async () => {
    const view = await mount();
    socket().answering = { ok: true };
    await pickOneVsOne();

    await giveUp();
    expect(searching()).toBe(true);
    await act(async () => view.unmount());
  });
});
