// tests/native/settingsLegalAndData.test.tsx — Settings opens the privacy policy and the terms on
// the server's own host, hands the player their data export, and names the app's version.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Share, Text } from 'react-native';
import Constants from 'expo-constants';

import { renderApp } from './harness/renderApp';
import { route } from './mocks/http';

jest.mock('@/lib/device/pushRegistration', () => ({
  registerForPush: async () => {},
  forgetPushRegistration: () => {},
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn() }),
  usePathname: () => '/lobby',
}));

import { SettingsModal } from '@/components/SettingsModal';
import { useAuth } from '@/context/AuthContext';
import { useBanner } from '@/context/NotificationContext';
import { getApiUrl } from '@/lib/query-client';
import { en as locale } from '@/locales/en';
import { setWindow } from './harness/env';

const SIGNED_IN = { id: 'u1', username: 'Ana', tutorialSeenAt: null };
const EXPORT = { exportedAt: '2026-11-30T12:00:00.000Z', tables: { users: [{ username: 'Ana' }] } };

function Probe() {
  const { notification } = useBanner();
  const { user } = useAuth();
  return (
    <>
      <Text testID="banner">{notification?.title ?? 'none'}</Text>
      <Text testID="user">{user?.username ?? 'signed-out'}</Text>
    </>
  );
}

async function mount(user: typeof SIGNED_IN | null) {
  await setWindow({ width: 568, height: 320 });
  await renderApp(
    <>
      <Probe />
      <SettingsModal visible onClose={() => {}} />
    </>,
    user ? { user } : {}
  );
  if (user) await waitFor(() => expect(screen.getByTestId('user').props.children).toBe(user.username));
}

let opened: jest.SpiedFunction<typeof Linking.openURL>;
let shared: jest.SpiedFunction<typeof Share.share>;

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  opened = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  shared = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
  route('GET', '/api/users/me/export', { body: EXPORT });
});

describe('the legal pages', () => {
  for (const [label, path] of [
    [locale['legal.privacyPolicy'], '/privacy'],
    [locale['legal.terms'], '/terms'],
  ] as const) {
    it(`opens ${path} on the server's host, signed in or not`, async () => {
      for (const user of [SIGNED_IN, null]) {
        opened.mockClear();
        await mount(user);
        await act(async () => {
          fireEvent.press(screen.getByLabelText(label));
        });
        expect(opened).toHaveBeenCalledTimes(1);
        const url = String(opened.mock.calls[0]![0]);
        expect(new URL(url).pathname).toBe(path);
        expect(new URL(url).origin).toBe(new URL(getApiUrl()).origin);
        screen.unmount();
      }
    });
  }
});

describe('downloading my data', () => {
  it('shares the export the server answered', async () => {
    await mount(SIGNED_IN);
    await act(async () => {
      fireEvent.press(screen.getByLabelText(locale['settings.exportData']));
    });
    await waitFor(() => expect(shared).toHaveBeenCalledTimes(1));
    const message = (shared.mock.calls[0]![0] as { message: string }).message;
    expect(JSON.parse(message)).toEqual(EXPORT);
    expect(screen.getByTestId('banner').props.children).toBe('none');
  });

  it('says so when the server refuses', async () => {
    route('GET', '/api/users/me/export', { status: 500, body: 'nope' });
    await mount(SIGNED_IN);
    await act(async () => {
      fireEvent.press(screen.getByLabelText(locale['settings.exportData']));
    });
    await waitFor(() => expect(screen.getByTestId('banner').props.children).toBe(locale['settings.exportFailedTitle']));
    expect(shared).not.toHaveBeenCalled();
  });

  it('is not offered to a signed-out player', async () => {
    await mount(null);
    expect(screen.queryByLabelText(locale['settings.exportData'])).toBeNull();
  });
});

describe('the version line', () => {
  it("names the app's version", async () => {
    const original = Object.getOwnPropertyDescriptor(Constants, 'expoConfig');
    const config = { ...(Constants.expoConfig ?? {}), version: '9.8.7' };
    Object.defineProperty(Constants, 'expoConfig', { configurable: true, get: () => config });
    try {
      await mount(SIGNED_IN);
      expect(screen.getByText(locale['settings.version'].replace('{{version}}', '9.8.7'))).toBeTruthy();
    } finally {
      if (original) Object.defineProperty(Constants, 'expoConfig', original);
    }
  });
});
