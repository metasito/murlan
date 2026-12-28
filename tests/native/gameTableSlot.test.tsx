// On web the table is a chunk of its own: until it is in no part of the game screen runs, or the deal would be played unseen.
import { expect, it, jest } from '@jest/globals';
import React from 'react';
import { Text } from 'react-native';
import { act } from '@testing-library/react-native';
import { translate, DEFAULT_LOCALE } from '@/shared/i18n';
import { renderApp } from './harness/renderApp';

jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: jest.fn() } }));

let mockSettle: { arrives: () => void; fails: () => void };
jest.mock('@/components/tableChunk', () => ({
  tableChunk: () =>
    new Promise((resolve, reject) => {
      mockSettle = { arrives: () => resolve({ GameTable: () => null }), fails: () => reject(new Error('Loading chunk failed')) };
    }),
}));

import { atTable } from '@/components/gameTableSlot.web';

const ran = jest.fn();
let mockRoom: 'offline' | null = 'offline';
const Game = atTable(() => {
  ran();
  return <Text>the game</Text>;
}, () => mockRoom);

it('runs a screen with no match at once, offers the way back and another try where the table cannot be had, and runs the game only once it is in', async () => {
  mockRoom = null;
  const sentOn = await renderApp(<Game />);
  expect(sentOn.getByText('the game')).toBeTruthy();
  await sentOn.unmount();
  ran.mockClear();
  mockRoom = 'offline';

  const failed = await renderApp(<Game />);
  expect(failed.getByLabelText(translate(DEFAULT_LOCALE, 'common.loading'))).toBeTruthy();
  expect(ran).not.toHaveBeenCalled();
  await act(async () => mockSettle.fails());
  expect(failed.getByText(translate(DEFAULT_LOCALE, 'lobby.titleVsBot'))).toBeTruthy();
  expect(failed.getByLabelText(translate(DEFAULT_LOCALE, 'common.retry'))).toBeTruthy();
  expect(ran).not.toHaveBeenCalled();
  await failed.unmount();

  const view = await renderApp(<Game />);
  await act(async () => mockSettle.arrives());
  expect(view.getByText('the game')).toBeTruthy();
});
