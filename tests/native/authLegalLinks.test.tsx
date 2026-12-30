// tests/native/authLegalLinks.test.tsx — the sign-up form names what creating an account agrees
// to, and opens each document on the server's own host.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Linking, Text } from 'react-native';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (on: () => void) => (require('react') as typeof React).useEffect(on, [on]),
}));

import AuthScreen from '@/app/auth';
import { useBanner } from '@/context/NotificationContext';
import { getApiUrl } from '@/lib/query-client';
import { en, en as locale } from '@/locales/en';
import { it as it_ } from '@/locales/it';
import { sq } from '@/locales/sq';
import { renderApp } from './harness/renderApp';

let opened: jest.SpiedFunction<typeof Linking.openURL>;

beforeEach(() => {
  jest.clearAllMocks();
  opened = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});

function Banner() {
  return <Text testID="banner">{useBanner().notification?.title ?? 'none'}</Text>;
}

async function registerTab() {
  const view = await renderApp(
    <>
      <Banner />
      <AuthScreen />
    </>
  );
  await act(async () => {
    fireEvent.press(screen.getByRole('tab', { name: locale['auth.tabRegister'] }));
  });
  return view;
}

describe('the sign-up form', () => {
  it('says what creating an account agrees to, on the register tab only', async () => {
    const view = await renderApp(<AuthScreen />);
    expect(screen.queryByTestId('consent')).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByRole('tab', { name: locale['auth.tabRegister'] }));
    });
    const said = within(screen.getByTestId('consent')).getAllByText(/./, { includeHiddenElements: true });
    expect(said.map((words) => words.props.children).join('')).toBe(locale['legal.agreeOnRegister']);
    await view.unmount();
  });

  it('names both pages where there is room for few words, in every language', () => {
    for (const words of [en, it_, sq]) {
      const [terms, privacy] = [words['legal.termsShort'], words['legal.privacyShort']].map((name) => words['legal.agreeOnRegisterShort'].indexOf(name));
      expect(terms).toBeGreaterThan(0);
      expect(privacy).toBeGreaterThan(terms!);
    }
  });

  for (const [label, path] of [
    [locale['legal.terms'], '/terms'],
    [locale['legal.privacyPolicy'], '/privacy'],
  ] as const) {
    it(`opens ${path} on the server's host`, async () => {
      const view = await registerTab();
      await act(async () => {
        fireEvent.press(screen.getByLabelText(label));
      });
      expect(opened).toHaveBeenCalledTimes(1);
      const url = new URL(String(opened.mock.calls[0]![0]));
      expect(url.pathname).toBe(path);
      expect(url.searchParams.get('lang')).toBe('en');
      expect(url.origin).toBe(new URL(getApiUrl()).origin);
      await view.unmount();
    });
  }

  it('says so when the page cannot be opened', async () => {
    opened.mockRejectedValue(new Error('no browser'));
    const view = await registerTab();
    expect(screen.getByTestId('banner').props.children).toBe('none');
    await act(async () => {
      fireEvent.press(screen.getByLabelText(locale['legal.terms']));
    });
    expect(opened).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId('banner').props.children).toBe(locale['legal.openFailedTitle']));
    await view.unmount();
  });
});
