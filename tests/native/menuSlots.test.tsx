// tests/native/menuSlots.test.tsx — on web the settings, the rules and the tutorial are chunks of
// their own: one that cannot be had says so and leaves the player a way on, never a dead button.
import { beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent } from '@testing-library/react-native';
import { translate, DEFAULT_LOCALE } from '@/shared/i18n';
import { renderApp } from './harness/renderApp';

const mockReload = jest.fn(async () => {});
jest.mock('expo', () => ({ ...(jest.requireActual('expo') as object), reloadAppAsync: () => mockReload() }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: jest.fn() },
}));

// Missing at first, for the ones asked for as the module loads, ahead of this line.
let mockArrives: boolean | undefined;
async function mockChunk(name: string) {
  if (!mockArrives) throw new Error('Loading chunk failed');
  const { Text } = require('react-native') as typeof import('react-native');
  return function Arrived() {
    return <Text>{name}</Text>;
  };
}
jest.mock('@/components/menuChunks', () => ({
  innerChunk: () => mockChunk('the rooms'),
  rulesChunk: () => mockChunk('the rules'),
  settingsChunk: () => mockChunk('the settings'),
  tutorialChunk: () => mockChunk('the tutorial'),
}));

import { RulesSlot, SettingsSlot } from '@/components/menuSlots.web';

const say = (key: Parameters<typeof translate>[1]) => translate(DEFAULT_LOCALE, key);

beforeEach(() => {
  mockReload.mockClear();
});

it('a screen that failed to load offers the page again', async () => {
  const view = await renderApp(<RulesSlot />);
  await act(async () => {});
  await fireEvent.press(view.getByLabelText(say('common.retry')));
  expect(mockReload).toHaveBeenCalledTimes(1);
  await view.unmount();
});

it('settings that failed to load close again and offer the page, and open once they can be had', async () => {
  const onClose = jest.fn();
  const view = await renderApp(<SettingsSlot visible onClose={onClose} />);
  await act(async () => {});
  expect(onClose).toHaveBeenCalledTimes(1);
  await fireEvent.press(view.getByLabelText(say('common.retry')));
  expect(mockReload).toHaveBeenCalledTimes(1);
  await view.unmount();

  mockArrives = true;
  const again = await renderApp(<SettingsSlot visible onClose={onClose} />);
  await act(async () => {});
  expect(again.getByText('the settings')).toBeTruthy();
  expect(onClose).toHaveBeenCalledTimes(1);
  await again.unmount();
});
