// tests/native/terminalNotice.test.tsx — the three screens the player cannot continue past
// share one shape and each names its own way out.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { Linking } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { en as locale } from '@/locales/en';

const mockStoreUrl = jest.fn<() => string | null>();
jest.mock('@/lib/storeListing', () => ({ storeListingUrl: () => mockStoreUrl() }));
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

    await fireEvent.press(view.getByRole('button', { name: text('notFound.link') }));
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
      fireEvent.press(view.getByRole('button', { name: text('notFound.link') }));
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

describe('UpdateRequired', () => {
  it('opens the store listing where there is one instead of reloading the same bundle', async () => {
    mockStoreUrl.mockReturnValue('market://details?id=com.murlan.cardgame');
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
    const view = await render(<UpdateRequired />);
    await act(async () => {
      requireUpdate();
    });

    expect(view.getByText(text('updateRequired.bodyStore'))).toBeTruthy();
    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: text('updateRequired.store') }));
    });
    expect(open).toHaveBeenCalledWith('market://details?id=com.murlan.cardgame');
    expect(reloadAppAsync).not.toHaveBeenCalled();
    await view.unmount();
  });

  it('reloads where no store listing is known', async () => {
    mockStoreUrl.mockReturnValue(null);
    const view = await render(<UpdateRequired />);

    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: text('updateRequired.reload') }));
    });
    expect(reloadAppAsync).toHaveBeenCalledTimes(1);
    await view.unmount();
  });
});
