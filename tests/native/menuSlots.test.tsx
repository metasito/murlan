// tests/native/menuSlots.test.tsx — on web the settings, the rules and the tutorial are chunks of
// their own: one that cannot be had says so and leaves the player a way on, never a dead button.
import { beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, renderHook } from '@testing-library/react-native';
import { translate, DEFAULT_LOCALE } from '@/shared/i18n';
import { useSettingsDoor } from '@/components/useSettingsDoor';
import { renderApp } from './harness/renderApp';

const mockReload = jest.fn(async () => {});
jest.mock('expo', () => ({ ...(jest.requireActual('expo') as object), reloadAppAsync: () => mockReload() }));
let mockFocused = true;
const mockMoved = new Set<(e: object) => void>();
const mockNavigation = {
  isFocused: () => mockFocused,
  addListener: (_: string, on: (e: object) => void) => {
    mockMoved.add(on);
    return () => mockMoved.delete(on);
  },
};
jest.mock('expo-router', () => ({
  useIsFocused: () => mockFocused,
  useNavigation: () => mockNavigation,
  router: { back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({}),
}));

// Missing at first, so a chunk asked for ahead of this line cannot be had; a chunk that is in stays in.
let mockArrives: boolean | undefined;
async function mockChunk(name: string) {
  if (!mockArrives) throw new Error('Loading chunk failed');
  const { Text } = require('react-native') as typeof import('react-native');
  const Arrived = () => <Text>{name}</Text>;
  return Object.assign(Arrived, { tableSettings: { GameSettingsSheet: Arrived }, tableMedals: { MedalsWon: Arrived } });
}
jest.mock('@/components/menuChunks', () => ({
  innerChunk: () => mockChunk('the rooms'),
  rulesChunk: () => mockChunk('the rules'),
  settingsChunk: () => mockChunk('the settings'),
  tutorialChunk: () => mockChunk('the tutorial'),
}));

// Idle preloads are tests/ui-rules/chunk.test.ts's subject. Here a chunk is
// fetched only when it is opened, so idle time never comes: a preload landing
// mid-file would have the settings in before the test that cannot have them.
const idleHost = globalThis as { requestIdleCallback?: unknown; cancelIdleCallback?: unknown };
const realIdle = idleHost.requestIdleCallback;
const realCancelIdle = idleHost.cancelIdleCallback;
idleHost.requestIdleCallback = () => 0;
idleHost.cancelIdleCallback = () => {};
const { RulesSlot, SettingsSlot } = require('@/components/menuSlots.web') as typeof import('@/components/menuSlots.web');
const { GameSettingsSheet } = require('@/components/table/settingsSheetSlot.web') as typeof import('@/components/table/settingsSheetSlot.web');
const { MedalsWon } = require('@/components/table/medalsSlot.web') as typeof import('@/components/table/medalsSlot.web');
if (realIdle) idleHost.requestIdleCallback = realIdle;
else delete idleHost.requestIdleCallback;
if (realCancelIdle) idleHost.cancelIdleCallback = realCancelIdle;
else delete idleHost.cancelIdleCallback;

const say = (key: Parameters<typeof translate>[1]) => translate(DEFAULT_LOCALE, key);

beforeEach(() => {
  mockReload.mockClear();
});

it('a screen on its way, and one that failed to load, says which it is, and the second why and offers the page again', async () => {
  const view = await renderApp(<RulesSlot />);
  expect(view.getByRole('header', { name: say('rules.headerTitle') })).toBeTruthy();
  await act(async () => {});
  expect(view.getByRole('header', { name: say('rules.headerTitle') })).toBeTruthy();
  expect(view.getByLabelText(`${say('common.pageFailedTitle')}. ${say('common.pageFailedBody')}`)).toBeTruthy();
  await fireEvent.press(view.getByLabelText(say('common.retry')));
  expect(mockReload).toHaveBeenCalledTimes(1);
  await view.unmount();
});

it('the table\'s settings give the table back when they cannot be had, and stand there once they can', async () => {
  const onClose = jest.fn();
  const sheet = <GameSettingsSheet rail={60} topPad={0} bottomPad={0} room={600} scale={1} onClose={onClose} onExit={() => {}} />;
  const shut = await renderApp(sheet);
  await act(async () => {});
  expect(onClose).toHaveBeenCalledTimes(1);
  await shut.unmount();
  mockArrives = true;
  const open = await renderApp(sheet);
  await act(async () => {});
  expect(open.getByText('the rooms')).toBeTruthy();
  expect(onClose).toHaveBeenCalledTimes(1);
  await open.unmount();
  mockArrives = undefined;
});

it('a result shows no medals while they cannot be had, and shows them once they can', async () => {
  const medals = <MedalsWon {...({ ids: ['first_win'] } as unknown as React.ComponentProps<typeof MedalsWon>)} />;
  const without = await renderApp(medals);
  await act(async () => {});
  expect(without.queryByText('the rooms')).toBeNull();
  await without.unmount();
  mockArrives = true;
  const late = await renderApp(medals);
  await act(async () => {});
  expect(late.getByText('the rooms')).toBeTruthy();
  await late.unmount();
  mockArrives = undefined;
});

it('settings that failed to load say so on a page of their own, and open once they can be had', async () => {
  const onClose = jest.fn();
  const view = await renderApp(<SettingsSlot visible onClose={onClose} onLeave={() => {}} />);
  await act(async () => {});
  expect(view.getByRole('header', { name: say('settings.title') })).toBeTruthy();
  expect(view.getByLabelText(`${say('common.pageFailedTitle')}. ${say('common.pageFailedBody')}`)).toBeTruthy();
  expect(view.getByTestId('portrait', { includeHiddenElements: true })).toBeTruthy();
  await fireEvent.press(view.getByLabelText(say('common.retry')));
  expect(mockReload).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  await fireEvent.press(view.getByLabelText(say('common.back')));
  expect(onClose).toHaveBeenCalledTimes(1);
  await view.unmount();

  mockArrives = true;
  const again = await renderApp(<SettingsSlot visible onClose={onClose} onLeave={() => {}} />);
  await act(async () => {});
  expect(again.getByText('the settings')).toBeTruthy();
  expect(onClose).toHaveBeenCalledTimes(1);
  await again.unmount();
});

it('the settings come back after the page opened out of them, and not once the player went on from there', async () => {
  const { result, rerender, unmount } = await renderHook(() => useSettingsDoor());
  const goes = async (...to: string[]) => {
    for (const name of to) {
      mockFocused = name === 'index';
      await act(async () => mockMoved.forEach((on) => on({ data: { state: { index: 0, routes: [{ name }] } } })));
      await rerender({});
    }
  };
  expect(result.current.asked).toBe(false);
  for (const [ways, back] of [
    [['tutorial', 'index'], true],
    [['tutorial', 'lobby', 'index'], false],
    [['tutorial', '(online)', 'index'], false],
  ] as const) {
    await act(async () => result.current.open());
    await act(async () => result.current.leave('/tutorial'));
    expect(result.current.visible).toBe(false);
    await goes(...ways);
    expect(result.current.visible).toBe(back);
  }
  expect(result.current.asked).toBe(true);
  await unmount();
});

it('settings that are only drawn once another page has come do not open over it', async () => {
  mockFocused = true;
  const { result, rerender, unmount } = await renderHook(() => useSettingsDoor());
  await act(async () => {
    result.current.open();
    mockFocused = false;
  });
  expect(result.current.visible).toBe(false);
  mockFocused = true;
  await rerender({});
  expect(result.current.visible).toBe(false);
  expect(result.current.isTaken()).toBe(false);
  await act(async () => result.current.open());
  expect(result.current.visible).toBe(true);
  await unmount();
});
