// On web the table is a chunk of its own: until it is in no part of the game screen runs, or the deal would be played unseen.
import { expect, it, jest } from '@jest/globals';
import React from 'react';
import { Text } from 'react-native';
import { act } from '@testing-library/react-native';
import { Hold } from '@/lib/theme';
import { translate, DEFAULT_LOCALE } from '@/shared/i18n';
import { renderApp } from './harness/renderApp';

jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() } }));

let mockSettle: { arrives: () => void; fails: () => void };
jest.mock('@/components/tableChunk', () => ({
  tableChunk: () =>
    new Promise((resolve, reject) => {
      mockSettle = { arrives: () => resolve({ GameTable: () => null }), fails: () => reject(new Error('Loading chunk failed')) };
    }),
}));

const mockBack: { onBack: (() => void) | null } = { onBack: null };
jest.mock('@/lib/browserBack', () => ({
  useBrowserBackGuard: (active: boolean, onBack: () => void) => {
    if (active) mockBack.onBack = onBack;
  },
}));

import { router } from 'expo-router';
import { atTable, onceTableIn } from '@/components/gameTableSlot.web';

const mockOnline = new Set<() => void>();
Object.assign(globalThis, {
  addEventListener: (type: string, run: () => void) => void (type === 'online' && mockOnline.add(run)),
  removeEventListener: (_: string, run: () => void) => void mockOnline.delete(run),
});

const ran = jest.fn();
let mockRoom: 'offline' | 'online' | 'friends' | null = 'offline';
const Game = atTable(() => {
  ran();
  return <Text>the game</Text>;
}, () => mockRoom);

// These two first: once the file is in, it stays.
it('opens a table out of its room once the file is in, and after a moment without it', async () => {
  jest.useFakeTimers();
  const open = jest.fn();
  onceTableIn(open);
  await act(async () => void jest.advanceTimersByTime(Hold.room - 1));
  expect(open).not.toHaveBeenCalled();
  await act(async () => void jest.advanceTimersByTime(1));
  expect(open).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
  await act(async () => mockSettle.fails());
});

it('waits in the room of its own table, known only once the page is loaded again, and the browser leads home from there as the key does', async () => {
  mockRoom = 'online';
  const view = await renderApp(<Game />);
  expect(view.getByTestId('room-online', { includeHiddenElements: true })).toBeTruthy();
  mockRoom = 'friends';
  await view.rerender(<Game />);
  expect(view.getByText(translate(DEFAULT_LOCALE, 'onlineLobby.title'))).toBeTruthy();
  expect(view.getByTestId('room-friends', { includeHiddenElements: true })).toBeTruthy();
  expect(view.queryByTestId('room-online', { includeHiddenElements: true })).toBeNull();
  mockBack.onBack!();
  expect(router.dismissTo).toHaveBeenCalledWith('/');
  await view.unmount();
});

it('runs a screen with no match at once, offers the way back and another try where the table cannot be had, asks again as the line comes back, and runs the game only once it is in', async () => {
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
  expect(failed.getByLabelText(new RegExp(translate(DEFAULT_LOCALE, 'gameTable.loadFailedTitle')))).toBeTruthy();
  expect(failed.getByText(translate(DEFAULT_LOCALE, 'lobby.titleVsBot'))).toBeTruthy();
  expect(failed.getByLabelText(translate(DEFAULT_LOCALE, 'common.retry'))).toBeTruthy();
  expect(ran).not.toHaveBeenCalled();

  const tried = mockSettle;
  await act(async () => void mockOnline.forEach((again) => again()));
  expect(failed.getByLabelText(translate(DEFAULT_LOCALE, 'common.loading'))).toBeTruthy();
  expect(mockSettle).not.toBe(tried);

  // The line drops and is back while this one is on its way: its failure is asked again, once.
  const second = mockSettle;
  await act(async () => void mockOnline.forEach((again) => again()));
  await act(async () => second.fails());
  expect(mockSettle).not.toBe(second);
  const third = mockSettle;
  await act(async () => third.fails());
  expect(mockSettle).toBe(third);
  expect(failed.getByLabelText(translate(DEFAULT_LOCALE, 'common.retry'))).toBeTruthy();
  await act(async () => void mockOnline.forEach((again) => again()));
  await act(async () => mockSettle.arrives());
  expect(failed.getByText('the game')).toBeTruthy();
});
