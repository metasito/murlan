// tests/native/quickmatchUndelivered.test.tsx — a search the server never heard of is not a search.
//
// The screen shows "searching" as the request goes out; a request that never lands leaves nothing
// on the server to match, so the screen goes back to the modes rather than spinning forever.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { setWindow } from './harness/env';
import { renderApp } from './harness/renderApp';
import { route } from './mocks/http';
import type { FakeSocket } from './mocks/socketIo';
import { INTENT_ACK_TIMEOUT_MS } from '@/lib/sendIntent';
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

const ONE_VS_ONE = new RegExp(`^${en['quickmatch.mode1v1Label']},`);
const pickOneVsOne = () =>
  act(async () => {
    fireEvent.press(screen.getByLabelText(ONE_VS_ONE));
  });
const searching = () => screen.queryByText(en['quickmatch.searching']) !== null;
const selecting = () => screen.queryByLabelText(ONE_VS_ONE) !== null;

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('a quickmatch request', () => {
  it('that never lands drops the player back to the modes', async () => {
    const view = await mount();
    await pickOneVsOne();
    expect(socket().sentAs('room:quickmatch')).toHaveLength(1);
    expect(searching()).toBe(true);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(INTENT_ACK_TIMEOUT_MS);
    });
    expect(searching()).toBe(false);
    expect(selecting()).toBe(true);
    await act(async () => view.unmount());
  });

  it('that the server heard keeps searching', async () => {
    const view = await mount();
    socket().answering = { ok: true };
    await pickOneVsOne();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(INTENT_ACK_TIMEOUT_MS);
    });
    expect(searching()).toBe(true);
    await act(async () => view.unmount());
  });
});
