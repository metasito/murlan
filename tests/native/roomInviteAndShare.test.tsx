// tests/native/roomInviteAndShare.test.tsx — the room's invite panel marks an
// invite sent only when the server says so, and Share never fails silently.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { DeviceEventEmitter, Platform, Share } from 'react-native';
import { fireEvent, act, within } from '@testing-library/react-native';
import { queriesSettled, renderApp } from './harness/renderApp';
import { setWindow } from './harness/env';
import { bannerLog } from './harness/bannerLog';
import { room } from './harness/wire';
import { httpRequests, route, unreachable, type HttpReply } from './mocks/http';
import { browserPictures } from './helpers/browserPictures';

import { en as locale } from '@/locales/en';
import { it as itLocale } from '@/locales/it';
import { sq as sqLocale } from '@/locales/sq';

const { shown, BannerLog } = bannerLog();
const mockSetString = jest.fn(async (_s: string) => true);

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() },
}));

jest.mock('expo-router/react-navigation', () => ({ ...jest.requireActual<object>('expo-router/react-navigation'), usePreventRemove: () => {} }));

jest.mock('expo-clipboard', () => ({
  setStringAsync: (s: string) => mockSetString(s),
}));

const RoomScreen = (require('@/app/(online)/room') as { default: React.ComponentType }).default;


const INVITE = locale['room.inviteA11yLabel'].replace('{{username}}', 'Besi');
const SENT = locale['room.inviteSentA11yLabel'].replace('{{username}}', 'Besi');

const BESI = [{ id: 'f1', username: 'Besi', lastSeen: null }];

const PORTRAIT = { width: 390, height: 844 };

/** The host alone in their lobby, with Besi online; `friends` answers the friends list once connected. */
async function renderRoom(
  friends: HttpReply | typeof unreachable | (() => Promise<HttpReply>) = { body: BESI },
  { window = PORTRAIT, onlineIds = ['f1'], joined = [] as string[], log = true } = {}
) {
  route('GET', '/api/friends', friends);
  await setWindow(window);
  const view = await renderApp(
    <>
      {log && <BannerLog />}
      <RoomScreen />
    </>,
    { user: { id: 'host', username: 'Ana' }, online: true, connected: true }
  );
  const players = ['host', ...joined].map((userId, seatIndex) => ({ seatIndex, userId, username: userId }));
  await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'host', players }));
  await view.socket().deliver('friend:online_list', { onlineIds });
  const ask = view.queryAllByRole('button', { name: locale['room.invite'] })[0];
  if (ask) await fireEvent.press(ask);
  if (typeof friends !== 'function') await queriesSettled();
  return view;
}

const inviteAck = (view: Awaited<ReturnType<typeof renderRoom>>) =>
  view.socket().acks.filter((a) => a.event === 'friend:invite').at(-1)!;
const friendsAsked = () => httpRequests().filter((r) => r.method === 'GET' && r.path === '/api/friends').length;

beforeEach(() => {
  process.env.EXPO_PUBLIC_DOMAIN = 'murlan.example';
  shown.length = 0;
  mockSetString.mockClear();
});

describe('the invite panel waits for the server', () => {
  it('shows sent only once the server acknowledges ok', async () => {
    const view = await renderRoom();
    await fireEvent.press(view.getByLabelText(INVITE));
    expect(view.queryByLabelText(SENT)).toBeNull();
    await act(async () => inviteAck(view).answer({ ok: true }));
    expect(view.getByLabelText(SENT)).toBeTruthy();
    await view.unmount();
  });

  it('resets the row when the invite was not sent', async () => {
    const view = await renderRoom();
    await fireEvent.press(view.getByLabelText(INVITE));
    await act(async () => inviteAck(view).answer({ ok: false, code: 'NEWER_SERVER_REFUSAL' }));
    expect(view.queryByLabelText(SENT)).toBeNull();
    expect(view.getByLabelText(INVITE)).toBeTruthy();
    await view.unmount();
  });

  it('says over the panel why the invite was not sent', async () => {
    const view = await renderRoom(undefined, { log: false });
    await fireEvent.press(view.getByLabelText(INVITE));
    await act(async () => inviteAck(view).answer({ ok: false, code: 'NEWER_SERVER_REFUSAL' }));
    await view.socket().deliver('friend:error', { code: 'NEWER_SERVER_REFUSAL', message: 'Not now.' });
    expect(within(view.getByTestId('modal-orientation-root')).getByText('Not now.', { includeHiddenElements: true })).toBeTruthy();
    await view.unmount();
  });

  it('says the friends list failed to load, with a retry', async () => {
    const view = await renderRoom(unreachable);
    await queriesSettled();
    const asked = friendsAsked();
    await fireEvent.press(view.getByLabelText(locale['friends.loadRetryA11yLabel']));
    expect(friendsAsked()).toBe(asked + 1);
    expect(view.queryByLabelText(locale['friends.emptyFriendsTitle'])).toBeNull();
    await view.unmount();
  });

  it('keeps the friends it has when a refresh fails, and only says it could not refresh', async () => {
    const view = await renderRoom();
    await queriesSettled();
    route('GET', '/api/friends', unreachable);
    await act(async () => view.socket().drop('transport close'));
    await act(async () => view.socket().open());
    await view.socket().deliver('friend:online_list', { onlineIds: ['f1'] });
    await queriesSettled();
    expect(view.getByLabelText(INVITE)).toBeTruthy();
    expect(view.getByText(locale['common.refreshFailed'])).toBeTruthy();
    expect(view.queryByText(locale['friends.loadErrorTitle'])).toBeNull();
    await view.unmount();
  });

  it('says the friends list is loading rather than empty', async () => {
    let answer = (_reply: HttpReply) => {};
    const view = await renderRoom(() => new Promise<HttpReply>((resolve) => (answer = resolve)));
    expect(view.queryByLabelText(locale['friends.emptyFriendsTitle'])).toBeNull();
    expect(view.getAllByLabelText(locale['common.loading']).length).toBeGreaterThan(0);
    await act(async () => answer({ body: BESI }));
    await view.unmount();
  });
});

describe('who the invite panel offers', () => {
  const EIGHT = Array.from({ length: 8 }, (_, i) => ({ id: `f${i + 1}`, username: `Miku${i + 1}`, lastSeen: null }));

  const [before, after] = locale['room.inviteA11yLabel'].split('{{username}}');
  const offeredIn = (view: Awaited<ReturnType<typeof renderRoom>>) =>
    view.getAllByLabelText(new RegExp(`^${before}Miku.*${after}$`)).map((row) => row.props.accessibilityLabel);
  const named = (...ids: number[]) => ids.map((i) => `${before}Miku${i}${after}`);

  it('every friend who is not in the room, those online first and then by name', async () => {
    const window = { width: 844, height: 390 };
    const view = await renderRoom({ body: [...EIGHT].reverse() }, { window, onlineIds: ['f7', 'f3'], joined: ['f1'] });
    expect(offeredIn(view)).toEqual(named(3, 7, 2, 4, 5, 6, 8));
    await view.unmount();
  });

  it('only those the search names, and says when it names nobody', async () => {
    const view = await renderRoom({ body: EIGHT });
    await fireEvent.changeText(view.getByLabelText(locale['room.friendsSearch']), ' KU5 ');
    expect(offeredIn(view)).toEqual(named(5));
    await fireEvent.changeText(view.getByLabelText(locale['room.friendsSearch']), 'zz');
    expect(view.getByLabelText(locale['room.friendsNoMatch'])).toBeTruthy();
    await view.unmount();
  });

  it('says the friends are all here, not that there are none', async () => {
    const view = await renderRoom({ body: EIGHT.slice(0, 2) }, { joined: ['f1', 'f2'] });
    expect(view.queryByLabelText(locale['friends.emptyFriendsTitle'])).toBeNull();
    expect(view.getByLabelText(locale['room.friendsAllHere'])).toBeTruthy();
    await view.unmount();
  });

  it('says there are no friends where there are none', async () => {
    const view = await renderRoom({ body: [] });
    expect(view.getByLabelText(locale['friends.emptyFriendsTitle'])).toBeTruthy();
    await view.unmount();
  });

  it('keeps saying invited after the sheet is closed and opened again', async () => {
    const view = await renderRoom();
    await fireEvent.press(view.getByLabelText(INVITE));
    await act(async () => inviteAck(view).answer({ ok: true }));
    await fireEvent.press(view.getByLabelText(locale['common.close']));
    await fireEvent.press(view.getAllByRole('button', { name: locale['room.invite'] })[0]);
    expect(view.getByLabelText(SENT)).toBeTruthy();
    await view.unmount();
  });

  it('gives an offline friend nothing can reach the room link, along with the invite', async () => {
    const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    const view = await renderRoom({ body: [{ ...BESI[0], notifiable: false }] }, { onlineIds: [] });
    await fireEvent.press(view.getByLabelText(locale['room.sendLinkA11yLabel'].replace('{{username}}', 'Besi')));
    expect((spy.mock.calls[0]![0] as { message: string }).message).toContain('/join/ABCDEF');
    expect(view.socket().acks.some((a) => a.event === 'friend:invite')).toBe(true);
    spy.mockRestore();
    await view.unmount();
  });

  const LINK = locale['room.sendLinkA11yLabel'].replace('{{username}}', 'Besi');
  const UNREACHABLE = { body: [{ ...BESI[0], notifiable: false }] };
  const invitesSent = (view: Awaited<ReturnType<typeof renderRoom>>) => view.socket().acks.filter((a) => a.event === 'friend:invite');

  it('marks nobody invited by a share that was dismissed', async () => {
    const spy = jest.spyOn(Share, 'share').mockRejectedValue(Object.assign(new Error('x'), { name: 'AbortError' }));
    const view = await renderRoom(UNREACHABLE, { onlineIds: [] });
    await fireEvent.press(view.getByLabelText(LINK));
    expect(invitesSent(view)).toEqual([]);
    spy.mockRestore();
    await view.unmount();
  });

  it('says a copied link is copied, and offers it again', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    browserPictures();
    const view = await renderRoom(UNREACHABLE, { onlineIds: [] });
    await fireEvent.press(view.getByLabelText(LINK));
    await act(async () => invitesSent(view).at(-1)!.answer({ ok: true }));
    expect(within(view.getByTestId('modal-orientation-root')).getByText(locale['common.copied'], { includeHiddenElements: true })).toBeTruthy();
    expect(view.getByLabelText(LINK).props.accessibilityState?.disabled).toBeFalsy();
    os.restore();
    await view.unmount();
  });

  it('ticks an invite that was sent', async () => {
    const view = await renderRoom();
    await fireEvent.press(view.getByLabelText(INVITE));
    await act(async () => inviteAck(view).answer({ ok: true }));
    expect(within(view.getByLabelText(SENT)).queryByText(locale['room.invited'], { includeHiddenElements: true })).toBeNull();
    await view.unmount();
  });

  it('offers the room link where there are no friends yet', async () => {
    const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    const view = await renderRoom({ body: [] });
    await fireEvent.press(within(view.getByTestId('modal-orientation-root')).getByRole('button', { name: locale['room.share'] }));
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    await view.unmount();
  });

  it('lets a key in the row be pressed while the keyboard is up', async () => {
    const view = await renderRoom();
    const row = view.getByTestId('dialog-row');
    expect(row.props.keyboardShouldPersistTaps).toBe('handled');
    await view.unmount();
  });

  it('gives the names and keys the sheet while the keyboard is up, and keeps the field', async () => {
    const view = await renderRoom(undefined, { window: { width: 844, height: 390 } });
    await act(async () => {
      DeviceEventEmitter.emit('keyboardWillShow', { endCoordinates: { height: 200, screenY: 190 } });
      DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates: { height: 200, screenY: 190 } });
    });
    const sheet = within(view.getByTestId('modal-orientation-root'));
    expect(sheet.queryAllByTestId('friend-figure')).toEqual([]);
    expect(sheet.queryByText(locale['room.inviteFriendsTitle'], { includeHiddenElements: true })).toBeNull();
    expect(sheet.getByLabelText(locale['room.friendsSearch'])).toBeTruthy();
    expect(sheet.getByLabelText(INVITE)).toBeTruthy();
    await view.unmount();
  });
});

describe('share', () => {
  it('ignores a share the player dismissed', async () => {
    const spy = jest.spyOn(Share, 'share').mockRejectedValue(Object.assign(new Error('x'), { name: 'AbortError' }));
    const view = await renderRoom();
    await fireEvent.press(view.getByLabelText(locale['room.share']));
    expect(shown).toEqual([]);
    spy.mockRestore();
    await view.unmount();
  });

  it('reports a share that failed', async () => {
    const spy = jest.spyOn(Share, 'share').mockRejectedValue(new Error('boom'));
    const view = await renderRoom();
    await fireEvent.press(view.getByLabelText(locale['room.share']));
    expect(shown).toContainEqual(expect.objectContaining({ type: 'game_error', message: locale['room.shareFailed'] }));
    spy.mockRestore();
    await view.unmount();
  });

  it('shares the code and an https join link', async () => {
    const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    const view = await renderRoom();
    await fireEvent.press(view.getByLabelText(locale['room.share']));
    const { message } = spy.mock.calls[0][0] as { message: string };
    expect(message).toContain('ABCDEF');
    expect(message).toContain('https://murlan.example/join/ABCDEF');
    expect(message).not.toContain('//join');
    spy.mockRestore();
    await view.unmount();
  });

  it('carries the code and the link in every locale', () => {
    for (const messages of [locale, itLocale, sqLocale]) {
      expect(messages['room.shareMessage']).toContain('{{code}}');
      expect(messages['room.shareMessage']).toContain('{{link}}');
    }
  });

  it('copies the invite on a web browser with no share sheet', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    browserPictures();
    const spy = jest.spyOn(Share, 'share');
    const view = await renderRoom();
    await fireEvent.press(view.getByLabelText(locale['room.share']));
    expect(spy).not.toHaveBeenCalled();
    expect(mockSetString).toHaveBeenCalledWith(expect.stringContaining('https://murlan.example/join/ABCDEF'));
    spy.mockRestore();
    os.restore();
    await view.unmount();
  });

  it('reports a copy that failed', async () => {
    mockSetString.mockRejectedValueOnce(new Error('denied'));
    const view = await renderRoom();
    await fireEvent.press(view.getByLabelText(locale['common.copy']));
    expect(shown).toContainEqual(expect.objectContaining({ type: 'game_error', message: locale['room.copyFailed'] }));
    await view.unmount();
  });
});
