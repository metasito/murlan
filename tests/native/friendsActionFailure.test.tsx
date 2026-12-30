// tests/native/friendsActionFailure.test.tsx — a friend action the server
// refused puts the row back and says so; a pending list that failed to load
// says that instead of "nothing pending".
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React, { useEffect } from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';

import { useBanner, type NotificationData } from '@/context/NotificationContext';
import { queryClient as qc } from '@/lib/query-client';
import { bannerLog } from './harness/bannerLog';
import { setWindow } from './harness/env';
import { renderApp } from './harness/renderApp';
import { httpRequests, route, unreachable, type HttpReply } from './mocks/http';

jest.mock('expo-router', () => {
  const ReactActual = require('react');
  return {
    router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
    useFocusEffect: (cb: () => void) => ReactActual.useEffect(cb, []),
  };
});

jest.mock('@/lib/device/pushRegistration', () => ({
  registerForPush: async () => {},
  forgetPushRegistration: () => {},
}));

const { shown, BannerLog } = bannerLog();

import FriendsScreen from '@/app/(online)/friends';


const SEED: Record<string, unknown[]> = {
  '/api/friends': [{ id: 'f1', username: 'Besi', lastSeen: null }],
  '/api/friends/requests': [{ id: 'r1', username: 'Dora', createdAt: '2026-09-01T10:00:00.000Z' }],
  '/api/friends/sent': [{ id: 's1', username: 'Gent', createdAt: '2026-09-01T10:00:00.000Z' }],
};

async function mount(failing: string[] = [], seed: Record<string, unknown[]> = SEED, banner = <BannerLog />) {
  for (const key of Object.keys(seed)) {
    if (failing.includes(key)) {
      route('GET', key, unreachable);
    } else {
      route('GET', key, { body: seed[key] });
      qc.setQueryData([key], seed[key]);
    }
  }
  await setWindow({ width: 390, height: 844 });
  return renderApp(
    <>
      {banner}
      <FriendsScreen />
    </>,
    { user: { id: 'u1', username: 'Ana' }, online: true }
  );
}

describe('a refused friend action is undone and reported', () => {
  beforeEach(() => {
    shown.length = 0;
  });

  const REFUSED: HttpReply = { status: 409, body: { message: 'Not any more.' } };
  const asked = (method: string, path: string) =>
    httpRequests().filter((r) => r.method === method && r.path === path).length;

  const cases: [string, RegExp, string, string, string, typeof REFUSED | typeof unreachable][] = [
    ['accept', /accept dora/i, 'Dora', 'POST', '/api/friends/accept/r1', REFUSED],
    ['cancel', /cancel your request to gent/i, 'Gent', 'DELETE', '/api/friends/requests/s1', REFUSED],
  ];
  for (const [name, label, username, method, path, answer] of cases) {
    it(`${name} puts the row back and shows the error`, async () => {
      route(method, path, answer);
      const view = await mount();
      await fireEvent.press(screen.getByLabelText(label));
      expect(screen.getByText(username)).toBeTruthy();
      await waitFor(() => expect(shown).toContainEqual(expect.objectContaining({ type: 'game_error' })));
      expect(asked(method, path)).toBe(1);
      await view.unmount();
    });
  }

  it('remove puts the friend back and shows the error', async () => {
    route('DELETE', '/api/friends/f1', REFUSED);
    const view = await mount();
    await fireEvent.press(screen.getByRole('button', { name: /^Besi, / }));
    await fireEvent.press(screen.getByLabelText('More for Besi: add, remove, report or block'));
    await fireEvent.press(screen.getByLabelText(/remove besi/i));
    await fireEvent.press(screen.getByLabelText(/remove besi/i));
    expect(screen.getByRole('button', { name: /^Besi, / })).toBeTruthy();
    await waitFor(() => expect(shown).toContainEqual(expect.objectContaining({ type: 'game_error' })));
    expect(asked('DELETE', '/api/friends/f1')).toBe(1);
    await view.unmount();
  });
});

describe('declining a request is held for the undo toast', () => {
  const DECLINE = '/api/friends/decline/r1';
  const declined = () => httpRequests().filter((r) => r.method === 'POST' && r.path === DECLINE).length;

  beforeEach(() => {
    shown.length = 0;
  });

  it('hides the row at once, offers the undo, and restores the row without calling the server', async () => {
    route('POST', DECLINE, { body: { ok: true } });
    const view = await mount();
    await fireEvent.press(screen.getByLabelText(/decline dora/i));
    expect(screen.queryByText('Dora')).toBeNull();
    const toast = shown.find((n) => n.title === 'Request declined')!;
    expect(toast.onPress).toBeDefined();
    await act(async () => toast.onPress!());
    expect(await screen.findByText('Dora')).toBeTruthy();
    expect(declined()).toBe(0);
    await view.unmount();
  });

  it('says the undo of the request declined last, not of one already sent', async () => {
    route('POST', DECLINE, { body: { ok: true } });
    const two = [...SEED['/api/friends/requests']!, { id: 'r2', username: 'Enis', createdAt: '2026-09-01T09:00:00.000Z' }];
    const onScreen: { current: NotificationData | null } = { current: null };
    const Banner = () => {
      const { notification } = useBanner();
      useEffect(() => {
        onScreen.current = notification;
      }, [notification]);
      return null;
    };
    const view = await mount([], { ...SEED, '/api/friends/requests': two }, <Banner />);
    await fireEvent.press(screen.getByLabelText(/decline dora/i));
    await fireEvent.press(screen.getByLabelText(/decline enis/i));
    await waitFor(() => expect(declined()).toBe(1));
    await act(async () => onScreen.current!.onPress!());
    expect(await screen.findByText('Enis')).toBeTruthy();
    expect(onScreen.current).toBeNull();
    await view.unmount();
  });

  it('sends the decline once the toast has had its time, and puts the row back if it fails', async () => {
    route('POST', DECLINE, unreachable);
    const view = await mount();
    await fireEvent.press(screen.getByLabelText(/decline dora/i));
    expect(declined()).toBe(0);
    await waitFor(() => expect(declined()).toBe(1), { timeout: 7000 });
    await waitFor(() => expect(screen.getByText('Dora')).toBeTruthy());
    await waitFor(() => expect(shown).toContainEqual(expect.objectContaining({ type: 'game_error' })));
    await view.unmount();
  }, 15000);

  it('sends it at once when the screen closes first', async () => {
    route('POST', DECLINE, { body: { ok: true } });
    const view = await mount();
    await fireEvent.press(screen.getByLabelText(/decline dora/i));
    await view.unmount();
    await waitFor(() => expect(declined()).toBe(1));
  });

  it('sends a held decline when the app goes to the background', async () => {
    route('POST', DECLINE, { body: { ok: true } });
    const listeners: ((state: string) => void)[] = [];
    const add = AppState.addEventListener as unknown as jest.Mock<(type: string, cb: (state: string) => void) => unknown>;
    const original = add.getMockImplementation();
    add.mockImplementation((type, cb) => {
      if (!new Error().stack?.includes('friends.tsx')) return original?.(type, cb) ?? { remove: () => {} };
      listeners.push(cb);
      return { remove: () => {} };
    });
    const view = await mount();
    await fireEvent.press(screen.getByLabelText(/decline dora/i));
    expect(declined()).toBe(0);
    await act(async () => listeners.forEach((cb) => cb('background')));
    await waitFor(() => expect(declined()).toBe(1));
    if (original) add.mockImplementation(original);
    await view.unmount();
  });

  it('keeps a held row hidden through a refetch, and undo re-shows it once', async () => {
    route('POST', DECLINE, { body: { ok: true } });
    const view = await mount();
    await fireEvent.press(screen.getByLabelText(/decline dora/i));
    await act(async () => {
      await qc.refetchQueries({ queryKey: ['/api/friends/requests'] });
    });
    expect(screen.queryByText('Dora')).toBeNull();
    await act(async () => shown.find((n) => n.title === 'Request declined')!.onPress!());
    expect(await screen.findAllByText('Dora')).toHaveLength(1);
    expect(declined()).toBe(0);
    await view.unmount();
  });

  it('counts a decline of a request that is already gone as done', async () => {
    route('POST', DECLINE, { status: 404, body: { message: 'Request not found' } });
    const view = await mount();
    await fireEvent.press(screen.getByLabelText(/decline dora/i));
    await act(async () => view.unmount());
    await waitFor(() => expect(declined()).toBe(1));
    expect(shown.filter((n) => n.type === 'game_error')).toHaveLength(0);
  });

  it('shows the age of an incoming request and no player menu on it', async () => {
    const view = await mount();
    expect(screen.getByText(/^Received /)).toBeTruthy();
    expect(screen.getByLabelText(/accept dora/i)).toBeTruthy();
    expect(screen.queryByLabelText(/more for dora/i)).toBeNull();
    await view.unmount();
  });
});

describe('the pending section tells a failed load from an empty one', () => {
  it('shows an error with retry, not "nothing pending"', async () => {
    const view = await mount(['/api/friends/requests']);
    expect(await screen.findByLabelText(/try loading your pending requests again/i)).toBeTruthy();
    expect(screen.queryByText(/nothing pending/i)).toBeNull();
    await view.unmount();
  });

  it("is not stale when the failing list never loaded, whatever the other list holds", async () => {
    const view = await mount(['/api/friends/requests'], { ...SEED, '/api/friends/sent': [] });
    expect(await screen.findByLabelText(/try loading your pending requests again/i)).toBeTruthy();
    expect(screen.queryByText("Couldn't refresh")).toBeNull();
    await view.unmount();
  });
});
