// The account screen is named, and introduced, for the tab it shows.
import { it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
}));

import AuthScreen from '@/app/auth';
import { translate } from '@/shared/i18n';
import { renderApp } from './harness/renderApp';

it('names the tab in its title and its subtitle', async () => {
  const view = await renderApp(<AuthScreen />, { me: { status: 401 }, cached: null });
  for (const [tab, subtitle] of [['auth.tabLogin', 'auth.subtitle'], ['auth.tabRegister', 'auth.subtitleRegister']] as const) {
    const name = translate('en', tab);
    await act(async () => {
      fireEvent.press(screen.getByRole('tab', { name }));
    });
    expect(screen.getByRole('header', { name })).toBeTruthy();
    expect(screen.getByText(translate('en', subtitle))).toBeTruthy();
  }
  await view.unmount();
});
