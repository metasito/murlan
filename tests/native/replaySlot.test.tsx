// tests/native/replaySlot.test.tsx — on web the replay is a chunk of its own: while it is on its way
// the screen says so, and one that cannot be had offers a reload rather than the app's crash screen.
import { expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent } from '@testing-library/react-native';
import { translate, DEFAULT_LOCALE } from '@/shared/i18n';
import { renderApp } from './harness/renderApp';

const mockReload = jest.fn(async () => {});
jest.mock('expo', () => ({ ...(jest.requireActual('expo') as object), reloadAppAsync: () => mockReload() }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({ id: 'r1' }),
}));

// Missing first, so the one asked for as the app starts fails too; a chunk that is in stays in.
let mockMissing = true;
jest.mock('@/components/ReplayView', () => {
  const { Text } = require('react-native') as typeof import('react-native');
  const View = () => <Text>the replay</Text>;
  return {
    __esModule: true,
    get ReplayView() {
      if (mockMissing) throw new Error('Loading chunk failed');
      return View;
    },
  };
});

import { ReplaySlot } from '@/components/ReplaySlot.web';

const RETRY = translate(DEFAULT_LOCALE, 'replay.retryA11yLabel');

it('says a chunk that failed to load could not be loaded, and its retry loads the page anew', async () => {
  const view = await renderApp(<ReplaySlot />);
  await act(async () => {});
  expect(view.queryByText('the replay')).toBeNull();
  await fireEvent.press(view.getByLabelText(RETRY));
  expect(mockReload).toHaveBeenCalledTimes(1);
});

it('shows the replay once its chunk is in', async () => {
  mockMissing = false;
  const view = await renderApp(<ReplaySlot />);
  await act(async () => {});
  expect(view.getByText('the replay')).toBeTruthy();
  expect(view.queryByLabelText(RETRY)).toBeNull();
});
