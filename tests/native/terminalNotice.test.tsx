// tests/native/terminalNotice.test.tsx — the three screens the player cannot continue past
// share one shape and each names its own way out.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { Linking, Platform } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { en as locale } from '@/locales/en';

const mockConfig: { android?: { package?: string } } = {};
jest.mock('expo-constants', () => ({ __esModule: true, default: { get expoConfig() { return mockConfig; } } }));
jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('expo', () => ({ ...jest.requireActual<object>('expo'), reloadAppAsync: jest.fn(async () => {}) }));
const reloadAppAsync = (require('expo') as { reloadAppAsync: jest.Mock }).reloadAppAsync;

import { ErrorFallback } from '@/components/ErrorFallback';
import { SessionReplacedNotice } from '@/components/SessionReplacedNotice';
import { UpdateRequired } from '@/components/UpdateRequired';
import { requireUpdate } from '@/lib/updateRequired';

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
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
  mockConfig.android = pkg ? { package: pkg } : undefined;
};
const PKG = 'com.murlan.cardgame';

describe('UpdateRequired', () => {
  beforeEach(async () => {
    await act(async () => {
      requireUpdate();
    });
  });

  it('on Android opens the store app, never a reload of the same bundle', async () => {
    setPlatform('android', PKG);
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
    const view = await render(<UpdateRequired />);

    expect(view.getByText(text('updateRequired.bodyStore'))).toBeTruthy();
    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: text('updateRequired.store') }));
    });
    expect(open).toHaveBeenCalledWith(`market://details?id=${PKG}`);
    expect(reloadAppAsync).not.toHaveBeenCalled();
    await view.unmount();
  });

  it('on Android falls back to the Play Store page when market:// is refused', async () => {
    setPlatform('android', PKG);
    const open = jest
      .spyOn(Linking, 'openURL')
      .mockRejectedValueOnce(new Error('no handler'))
      .mockResolvedValue(undefined as never);
    const view = await render(<UpdateRequired />);
    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: text('updateRequired.store') }));
    });
    expect(open).toHaveBeenLastCalledWith(`https://play.google.com/store/apps/details?id=${PKG}`);
    await view.unmount();
  });

  it('on iOS says to update from the App Store and offers no button', async () => {
    setPlatform('ios');
    const view = await render(<UpdateRequired />);
    expect(view.getByText(text('updateRequired.bodyIos'))).toBeTruthy();
    expect(view.queryByRole('button')).toBeNull();
    await view.unmount();
  });

  it('on Android with no package offers no button either', async () => {
    setPlatform('android');
    const view = await render(<UpdateRequired />);
    expect(view.queryByRole('button')).toBeNull();
    await view.unmount();
  });

  it('on web reloads', async () => {
    setPlatform('web');
    const view = await render(<UpdateRequired />);
    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: text('updateRequired.reload') }));
    });
    expect(reloadAppAsync).toHaveBeenCalledTimes(1);
    await view.unmount();
  });
});
