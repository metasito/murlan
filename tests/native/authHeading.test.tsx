// The account screen is named for the tab it shows.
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

it('names the tab in its title, once', async () => {
  const view = await renderApp(<AuthScreen />, { me: { status: 401 }, cached: null });
  for (const tab of ['auth.tabLogin', 'auth.tabRegister'] as const) {
    const name = translate('en', tab);
    await act(async () => {
      fireEvent.press(screen.getByRole('tab', { name }));
    });
    expect(screen.getAllByRole('header').map((header) => header.props.children)).toEqual([name]);
  }
  await view.unmount();
});
