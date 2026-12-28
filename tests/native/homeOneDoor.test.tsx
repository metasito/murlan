// tests/native/homeOneDoor.test.tsx — the settings open in a transition and a page is pushed in one, so home still
// answers for a moment after either was pressed: the first of the two is the only one that opens.
import { beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (...to: unknown[]) => mockPush(...to), replace: jest.fn(), back: jest.fn() },
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
}));

const mockSheet: { visible?: boolean; onClose?: () => void } = {};
jest.mock('@/components/SettingsModal', () => ({ SettingsModal: (props: object) => (Object.assign(mockSheet, props), null) }));

import HomeScreen from '@/app/index';
import { t } from '@/lib/i18n';
import { setMotion } from './harness/env';
import { renderApp } from './harness/renderApp';

const SETTINGS = () => screen.getByTestId('home-account-settings');
const WAYS_OUT = {
  play: () => screen.getByTestId('home-hero'),
  rules: () => screen.getByLabelText(t('rules.headerTitle')),
  friends: () => screen.getByLabelText(t('friends.title')),
  profile: () => screen.getByLabelText(/^Ana/),
};
const press = (...keys: (() => ReturnType<typeof SETTINGS>)[]) =>
  act(async () => {
    for (const key of keys) void fireEvent.press(key());
  });

beforeEach(async () => {
  mockPush.mockClear();
  await setMotion('on');
});

it.each(Object.entries(WAYS_OUT))('opens the settings or %s, whichever was pressed first', async (_name, out) => {
  const view = await renderApp(<HomeScreen />, { user: { id: 'u1', username: 'Ana', tutorialSeenAt: '2026-01-01T00:00:00.000Z' } });
  await press(SETTINGS, out);
  expect(mockSheet.visible).toBe(true);
  expect(mockPush).not.toHaveBeenCalled();

  await act(async () => mockSheet.onClose?.());
  expect(mockSheet.visible).toBe(false);
  await press(out, SETTINGS);
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockSheet.visible).toBe(false);
  await view.unmount();
});
