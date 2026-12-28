// tests/native/homeOneDoor.test.tsx — a page is pushed in a transition, so home still answers for a moment after
// its key was pressed: the first of two is the only one that opens.
import { beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';

const mockPush = jest.fn<(...to: unknown[]) => void>();
jest.mock('expo-router', () => ({
  router: { push: (...to: unknown[]) => mockPush(...to), replace: jest.fn(), back: jest.fn() },
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
}));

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

it.each(Object.entries(WAYS_OUT).flatMap(([name, out]) => (['settings', name] as const).map((first) => [name, first, out] as const)))('of the settings and %s opens %s, which was pressed first', async (_name, first, out) => {
  const view = await renderApp(<HomeScreen />, { user: { id: 'u1', username: 'Ana', tutorialSeenAt: '2026-01-01T00:00:00.000Z' } });
  await press(...(first === 'settings' ? [SETTINGS, out] : [out, SETTINGS]));
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush.mock.calls[0]?.[0] === '/settings').toBe(first === 'settings');
  await view.unmount();
});
