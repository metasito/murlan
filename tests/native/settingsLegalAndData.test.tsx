// tests/native/settingsLegalAndData.test.tsx — Settings opens the privacy policy and the terms on
// the server's own host, hands the player their data export, and names the app's version.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Share, StyleSheet, Text } from 'react-native';
import Constants from 'expo-constants';

import { renderApp } from './harness/renderApp';
import { httpRequests, route } from './mocks/http';

jest.mock('@/lib/device/pushRegistration', () => ({
  registerForPush: async () => {},
  forgetPushRegistration: () => {},
}));
// jest-expo's Constants carries no version, and its expoConfig cannot be redefined after load.
jest.mock('expo-constants', () => {
  const actual = jest.requireActual<{ default: { expoConfig?: object } }>('expo-constants');
  const constants = new Proxy(actual.default, {
    get: (target, prop, receiver) =>
      prop === 'expoConfig' ? { ...target.expoConfig, version: '9.8.7' } : Reflect.get(target, prop, receiver),
  });
  return { ...actual, __esModule: true, default: constants };
});
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  usePathname: () => '/lobby',
}));

import { SettingsModal } from '@/components/SettingsModal';
import { useAuth } from '@/context/AuthContext';
import { useBanner } from '@/context/NotificationContext';
import { getApiUrl } from '@/lib/query-client';
import { en as locale } from '@/locales/en';
import { FontSize } from '@/lib/theme';
import { setWindow } from './harness/env';

const SIGNED_IN = { id: 'u1', username: 'Ana', tutorialSeenAt: null };
const VERSION = '9.8.7';
const LINK = '/api/users/me/export/download?token=abc123';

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

async function mount(user: typeof SIGNED_IN | null, view: 'settings.viewHelp' | 'settings.viewAccount' = 'settings.viewHelp') {
  await setWindow({ width: 568, height: 320 });
  await renderApp(
    <>
      <Probe />
      <SettingsModal />
    </>,
    user ? { user } : {}
  );
  if (user) await waitFor(() => expect(screen.getByTestId('user').props.children).toBe(user.username));
  await fireEvent.press(screen.getByLabelText(locale[view]));
}

let opened: jest.SpiedFunction<typeof Linking.openURL>;
let shared: jest.SpiedFunction<typeof Share.share>;

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  opened = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  shared = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
  route('POST', '/api/users/me/export/link', { body: { path: LINK } });
});

describe('the legal pages', () => {
  for (const [label, path] of [
    [locale['legal.privacyPolicy'], '/privacy'],
    [locale['legal.terms'], '/terms'],
  ] as const) {
    for (const user of [SIGNED_IN, null]) {
      it(`opens ${path} on the server's host, ${user ? 'signed in' : 'signed out'}`, async () => {
        await mount(user);
        await act(async () => {
          fireEvent.press(screen.getByLabelText(label));
        });
        expect(opened).toHaveBeenCalledTimes(1);
        const url = String(opened.mock.calls[0]![0]);
        expect(new URL(url).pathname).toBe(path);
        expect(new URL(url).searchParams.get('lang')).toBe('en');
        expect(new URL(url).origin).toBe(new URL(getApiUrl()).origin);
        expect(screen.getByTestId('banner').props.children).toBe('none');
      });
    }
  }

  it('says so when the page cannot be opened', async () => {
    opened.mockRejectedValue(new Error('no browser'));
    await mount(SIGNED_IN);
    await act(async () => {
      fireEvent.press(screen.getByLabelText(locale['legal.privacyPolicy']));
    });
    expect(opened).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId('banner').props.children).toBe(locale['legal.openFailedTitle']));
  });
});

describe('downloading my data', () => {
  it("opens the server's single-use link in the browser, never the share sheet", async () => {
    await mount(SIGNED_IN, 'settings.viewAccount');
    await act(async () => {
      fireEvent.press(screen.getByLabelText(locale['settings.exportData']));
    });
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1));
    const url = new URL(String(opened.mock.calls[0]![0]));
    expect(url.origin).toBe(new URL(getApiUrl()).origin);
    expect(url.pathname + url.search).toBe(LINK);
    expect(shared).not.toHaveBeenCalled();
    expect(screen.getByTestId('banner').props.children).toBe('none');
  });

  it('says so when the server refuses', async () => {
    route('POST', '/api/users/me/export/link', { status: 500, body: 'nope' });
    await mount(SIGNED_IN, 'settings.viewAccount');
    await act(async () => {
      fireEvent.press(screen.getByLabelText(locale['settings.exportData']));
    });
    await waitFor(() => expect(screen.getByTestId('banner').props.children).toBe(locale['settings.exportFailedTitle']));
    expect(opened).not.toHaveBeenCalled();
  });

  it('is not offered to a signed-out player', async () => {
    await mount(null, 'settings.viewAccount');
    expect(screen.getByLabelText(locale['settings.signIn'])).toBeTruthy();
    expect(screen.queryByLabelText(locale['settings.exportData'])).toBeNull();
  });
});

describe('the version line', () => {
  it("names the app's version", async () => {
    expect(Constants.expoConfig?.version).toBe(VERSION);
    await mount(SIGNED_IN);
    expect(StyleSheet.flatten(screen.getByText(locale['settings.version'].replace('{{version}}', VERSION)).props.style).fontSize).toBe(FontSize.sm);
  });
});

describe('who may watch', () => {
  it('is on until it is turned off, and stays so on this device', async () => {
    await mount(SIGNED_IN, 'settings.viewAccount');
    route('POST', '/api/users/me/friends-may-watch', { body: { ...SIGNED_IN, friendsMayWatch: false } });
    const key = () => screen.getByRole('switch', { name: locale['settings.friendsMayWatch'] });
    expect(key()).toBeChecked();
    await act(async () => {
      fireEvent.press(key());
    });
    expect(key()).not.toBeChecked();
    expect(httpRequests().at(-1)).toEqual(expect.objectContaining({ path: '/api/users/me/friends-may-watch', body: { allowed: false } }));
  });
});
