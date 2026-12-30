// The account screen's title says what an account is for, once: its tab and its key already name what is done here.
import { it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (on: () => void) => (require('react') as typeof React).useEffect(on, [on]),
}));

import AuthScreen from '@/app/auth';
import { translate } from '@/shared/i18n';
import { renderApp } from './harness/renderApp';

it('says in its title what an account is for, once, on either tab', async () => {
  const view = await renderApp(<AuthScreen />, { me: { status: 401 }, cached: null });
  for (const tab of ['auth.tabLogin', 'auth.tabRegister'] as const) {
    await act(async () => {
      fireEvent.press(screen.getByRole('tab', { name: translate('en', tab) }));
    });
    expect(screen.getAllByRole('header').map((header) => header.props.children)).toEqual([translate('en', 'auth.keeps')]);
  }
  await view.unmount();
});
