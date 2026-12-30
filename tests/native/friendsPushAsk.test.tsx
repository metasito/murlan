// tests/native/friendsPushAsk.test.tsx — the Friends screen's line about web push: a key that asks
// for permission from its own tap, or what an iPhone has to do first. What the offer is decided from
// (lib/device/webPush.web.ts) is a browser's.
import { describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';

import { setWindow } from './harness/env';
import { queriesSettled, renderApp } from './harness/renderApp';
import { route } from './mocks/http';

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

jest.mock('@/lib/device/webPush', () => ({ pushOffer: jest.fn(), askForPush: jest.fn(async () => {}) }));

import FriendsScreen from '@/app/(online)/friends';
import { askForPush, pushOffer } from '@/lib/device/webPush';

async function mount(offer: 'ask' | 'install') {
  jest.mocked(pushOffer).mockResolvedValue(offer);
  route('GET', '/api/friends', { body: [{ id: 'f1', username: 'Besi', lastSeen: null }] });
  route('GET', '/api/friends/sent', { body: [] });
  await setWindow({ width: 844, height: 390 });
  const view = await renderApp(<FriendsScreen />, { user: { id: 'u1', username: 'Ana' }, online: true, connected: true });
  await queriesSettled();
  return view;
}

describe('notifications of an invite on the web', () => {
  it('asks only when the key is pressed, and takes the line away', async () => {
    const view = await mount('ask');
    expect(askForPush).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Turn on' }));
    expect(askForPush).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Turn on')).toBeNull();
    await view.unmount();
  });

  it('tells an iPhone in the browser what it takes, with no key', async () => {
    const view = await mount('install');
    expect(screen.getByText(/add the game to your Home Screen/)).toBeTruthy();
    expect(screen.queryByText('Turn on')).toBeNull();
    await view.unmount();
  });
});
