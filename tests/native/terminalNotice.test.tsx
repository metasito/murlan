// tests/native/terminalNotice.test.tsx — the three screens the player cannot continue past
// share one shape and each names its own way out.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { Linking, Platform } from 'react-native';
import { act, fireEvent, render, within, type screen } from '@testing-library/react-native';
import { en as locale } from '@/locales/en';

const mockConfig: { android?: { package?: string } } = {};
jest.mock('expo-constants', () => ({ __esModule: true, default: { get expoConfig() { return mockConfig; } } }));
const mockSegments: string[] = [];
jest.mock('expo-router', () => ({ router: { dismissTo: jest.fn(), replace: jest.fn() }, useSegments: () => mockSegments }));
jest.mock('expo-updates', () => ({ __esModule: true, isEnabled: true, checkForUpdateAsync: jest.fn(), fetchUpdateAsync: jest.fn(), reloadAsync: jest.fn(async () => {}) }));
const mockUpdates = require('expo-updates') as { isEnabled: boolean } & Record<'checkForUpdateAsync' | 'fetchUpdateAsync' | 'reloadAsync', jest.Mock>;
jest.mock('expo', () => ({ ...jest.requireActual<object>('expo'), reloadAppAsync: jest.fn(async () => {}) }));
const reloadAppAsync = (require('expo') as { reloadAppAsync: jest.Mock }).reloadAppAsync;

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ErrorFallback } from '@/components/ErrorFallback';
import { SessionReplacedNotice } from '@/components/SessionReplacedNotice';
import { UpdateRequired } from '@/components/UpdateRequired';
import { router } from 'expo-router';
import eas from '@/eas.json';
import { requireUpdate } from '@/lib/updateRequired';
import { browserPictures } from './helpers/browserPictures';

const text = (key: keyof typeof locale) => locale[key];

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ErrorFallback', () => {
  it('says the match is left and keeps Restart the primary way out', async () => {
    const leaveTable = jest.fn(async () => {});
    const view = await render(<ErrorFallback error={new Error('boom')} resetError={() => {}} leaveTable={leaveTable} />);

    expect(view.getByText(text('errorFallback.message'))).toBeTruthy();
    expect(text('errorFallback.message')).toMatch(/leaves your current match/);
    expect(view.getByRole('button', { name: text('errorFallback.restart') })).toBeTruthy();
    expect(view.queryByText('Continue')).toBeNull();

    await fireEvent.press(view.getByRole('button', { name: text('common.backToMenu') }));
    expect(leaveTable).toHaveBeenCalledTimes(1);
    await view.unmount();
  });
});

describe('SessionReplacedNotice', () => {
  const payload = { code: 'SESSION_REPLACED', message: 'x' };

  it('offers Reconnect and a way home that does not take the session back', async () => {
    const onReconnect = jest.fn();
    const onLeave = jest.fn();
    const view = await render(<SessionReplacedNotice payload={payload} onReconnect={onReconnect} onLeave={onLeave} />);

    expect(view.getByText(text('sessionReplaced.title'))).toBeTruthy();
    expect(text('server.SESSION_REPLACED')).not.toMatch(/somewhere else|elsewhere/i);

    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: text('common.backToMenu') }));
    });
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(onReconnect).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: text('sessionReplaced.reconnect') }));
    });
    expect(onReconnect).toHaveBeenCalledTimes(1);
    await view.unmount();
  });
});

const setPlatform = (os: string, pkg?: string) => {
  if (os === 'web') browserPictures();
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
  mockConfig.android = pkg ? { package: pkg } : undefined;
};
const PKG = 'com.murlan.cardgame';

describe('UpdateRequired', () => {
  const published = (isAvailable: boolean) => {
    mockUpdates.isEnabled = true;
    mockUpdates.checkForUpdateAsync.mockImplementation(async () => ({ isAvailable }));
    mockUpdates.fetchUpdateAsync.mockImplementation(async () => ({ isNew: true }));
  };
  const shown = async () => {
    const view = await render(<UpdateRequired />);
    const press = (key: keyof typeof locale) =>
      act(async () => {
        fireEvent.press(view.getByRole('button', { name: text(key) }));
      });
    return { view, press };
  };
  let open: jest.Spied<typeof Linking.openURL>;
  beforeEach(async () => {
    mockSegments.length = 0;
    published(false);
    open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
    await act(async () => {
      requireUpdate();
    });
  });

  it('loads the update published for this build before it sends anybody to a store', async () => {
    setPlatform('ios');
    published(true);
    const { view, press } = await shown();
    await press('updateRequired.get');
    expect(mockUpdates.fetchUpdateAsync).toHaveBeenCalledTimes(1);
    expect(mockUpdates.reloadAsync).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    await view.unmount();
  });

  it.each([
    ['nothing is published', () => published(false)],
    ['the check fails', () => void mockUpdates.checkForUpdateAsync.mockImplementation(async () => Promise.reject(new Error('timeout')))],
    ['updates are off', () => void (mockUpdates.isEnabled = false)],
  ] as [string, () => void][])('on iOS opens the App Store page of the app eas submits when %s', async (_, given) => {
    setPlatform('ios');
    given();
    const { view, press } = await shown();
    await press('updateRequired.get');
    expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(mockUpdates.isEnabled ? 1 : 0);
    expect(mockUpdates.reloadAsync).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith(`https://apps.apple.com/app/id${eas.submit.production.ios.ascAppId}`);
    await view.unmount();
  });

  it('on Android opens the store app, or its page when market:// is refused', async () => {
    setPlatform('android', PKG);
    const { view, press } = await shown();
    await press('updateRequired.get');
    expect(open).toHaveBeenCalledWith(`market://details?id=${PKG}`);
    open.mockRejectedValueOnce(new Error('no handler'));
    await press('updateRequired.get');
    expect(open).toHaveBeenLastCalledWith(`https://play.google.com/store/apps/details?id=${PKG}`);
    expect(reloadAppAsync).not.toHaveBeenCalled();
    await view.unmount();
  });

  // Last: what the player chose is kept until the app is loaded again.
  it('lets the player go on against the bots, and is back on the online screens', async () => {
    setPlatform('ios');
    const { view, press } = await shown();
    await press('lobby.titleVsBot');
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/lobby', params: { mode: 'bot' } });
    await view.unmount();

    const offline = await render(<UpdateRequired />);
    expect(offline.queryByText(text('updateRequired.title'))).toBeNull();
    await offline.unmount();

    mockSegments.push('(online)');
    const online = await render(<UpdateRequired />);
    expect(online.getByText(text('updateRequired.title'))).toBeTruthy();
    await online.unmount();
  });
});

/** Tells the scroller round `words` how high it is and how much is in it, and gives it back. */
async function lays(words: ReturnType<typeof screen.getByText>, viewport: number, content: number) {
  let scroller = words;
  while (!scroller.props.onContentSizeChange) scroller = scroller.parent!;
  await fireEvent(scroller, 'layout', { nativeEvent: { layout: { width: 300, height: viewport } } });
  await fireEvent(scroller, 'contentSizeChange', 300, content);
  return scroller;
}

describe('what does not fit says that it goes on', () => {
  const MORE = { includeHiddenElements: true };

  it('on a screen the player cannot continue past', async () => {
    setPlatform('android', PKG);
    mockSegments.splice(0, 1, '(online)');
    const view = await render(<UpdateRequired />);
    const body = view.getByText(text('updateRequired.bodyNative'));
    await lays(body, 300, 300);
    expect(view.queryByTestId('more-below', MORE)).toBeNull();
    await lays(body, 300, 420);
    expect(view.getByTestId('more-below', MORE)).toBeTruthy();
    await view.unmount();
  });

  it('in a dialog, whose keys stay outside what scrolls', async () => {
    const view = await render(<ConfirmDialog request={{ title: 'T', body: 'Long words', confirmLabel: 'Yes', cancelLabel: 'No', onConfirm: () => {} }} onClose={() => {}} />);
    const scroller = await lays(view.getByText('Long words'), 100, 180);
    expect(within(scroller).queryByRole('button', MORE)).toBeNull();
    expect(view.getByTestId('more-below', MORE)).toBeTruthy();
    await view.unmount();
  });
});
