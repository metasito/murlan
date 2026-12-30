// tests/native/playerMenu.test.tsx — Block and Report reach the server from a friend row, a block
// moves the player to the Blocked list, and Unblock takes them off it.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { queryClient as qc } from '@/lib/query-client';
import { bannerLog } from './harness/bannerLog';
import { setWindow } from './harness/env';
import { renderApp } from './harness/renderApp';
import { httpRequests, route } from './mocks/http';

jest.mock('expo-router', () => {
  const ReactActual = require('react');
  return {
    router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
    useFocusEffect: (cb: () => void) => ReactActual.useEffect(cb, []),
  };
});

jest.mock('@/lib/device/pushRegistration', () => ({
  registerForPush: async () => {},
  forgetPushRegistration: () => {},
}));

const { shown, BannerLog } = bannerLog();

import FriendsScreen from '@/app/(online)/friends';

const BESI = { id: 'f1', username: 'Besi', lastSeen: null };

async function mount() {
  let blocked: { id: string; username: string }[] = [];
  let friends: unknown[] = [BESI];
  route('GET', '/api/friends', () => ({ body: friends }));
  route('GET', '/api/friends/sent', { body: [] });
  route('GET', '/api/blocks', () => ({ body: blocked }));
  route('POST', '/api/blocks/f1', () => {
    blocked = [{ id: 'f1', username: 'Besi' }];
    friends = [];
    return { body: { ok: true } };
  });
  route('DELETE', '/api/blocks/f1', () => {
    blocked = [];
    return { body: { ok: true } };
  });
  route('POST', '/api/player-reports/f1', { status: 201, body: { ok: true } });
  qc.setQueryData(['/api/friends'], friends);
  await setWindow({ width: 390, height: 844 });
  return renderApp(
    <>
      <BannerLog />
      <FriendsScreen />
    </>,
    { user: { id: 'u1', username: 'Ana' }, online: true }
  );
}

const asked = (method: string, path: string) => httpRequests().filter((r) => r.method === method && r.path === path);

describe('the player menu on a friend row', () => {
  beforeEach(() => {
    shown.length = 0;
  });

  it('blocks only after the confirm, then lists the player under Blocked, and unblocks from there', async () => {
    const view = await mount();
    await fireEvent.press(screen.getByRole('button', { name: /^Besi, / }));
    await fireEvent.press(screen.getByLabelText('More for Besi: add, remove, report or block'));
    await fireEvent.press(screen.getByLabelText('Block Besi'));
    expect(asked('POST', '/api/blocks/f1')).toHaveLength(0);

    await fireEvent.press(screen.getByLabelText('Confirm blocking Besi'));
    await waitFor(() => expect(asked('POST', '/api/blocks/f1')).toHaveLength(1));
    await fireEvent.press(await screen.findByRole('button', { name: 'Blocked' }));
    expect(screen.getByRole('header', { name: 'Blocked' })).toBeTruthy();
    expect(screen.getByLabelText('Unblock Besi')).toBeTruthy();
    expect(shown).toContainEqual(expect.objectContaining({ title: 'Player blocked' }));

    await fireEvent.press(screen.getByLabelText('Unblock Besi'));
    await waitFor(() => expect(asked('DELETE', '/api/blocks/f1')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByLabelText('Unblock Besi')).toBeNull());
    await view.unmount();
  });

  it('removes a friend from the menu only after its own confirm step', async () => {
    route('DELETE', '/api/friends/f1', { body: { ok: true } });
    const view = await mount();
    await fireEvent.press(screen.getByRole('button', { name: /^Besi, / }));
    await fireEvent.press(screen.getByLabelText('More for Besi: add, remove, report or block'));
    await fireEvent.press(screen.getByLabelText('Remove Besi from friends'));
    expect(asked('DELETE', '/api/friends/f1')).toHaveLength(0);
    await fireEvent.press(screen.getByLabelText('Remove Besi from friends'));
    await waitFor(() => expect(asked('DELETE', '/api/friends/f1')).toHaveLength(1));
    await view.unmount();
  });

  it('sends a report with the chosen reason and the words typed, and nothing is blocked', async () => {
    const view = await mount();
    await fireEvent.press(screen.getByRole('button', { name: /^Besi, / }));
    await fireEvent.press(screen.getByLabelText('More for Besi: add, remove, report or block'));
    await fireEvent.press(screen.getByLabelText('Report Besi'));
    await fireEvent.press(screen.getByLabelText('Harassment'));
    await fireEvent.changeText(screen.getByLabelText('Details for the report, optional'), '  keeps insulting me  ');
    await fireEvent.press(screen.getByLabelText('Send the report about Besi'));

    await waitFor(() => expect(asked('POST', '/api/player-reports/f1')).toHaveLength(1));
    expect(asked('POST', '/api/player-reports/f1')[0]!.body).toEqual({
      reason: 'harassment',
      details: 'keeps insulting me',
    });
    await waitFor(() => expect(shown).toContainEqual(expect.objectContaining({ title: 'Thanks for reporting' })));
    expect(asked('POST', '/api/blocks/f1')).toHaveLength(0);
    await view.unmount();
  });
});
