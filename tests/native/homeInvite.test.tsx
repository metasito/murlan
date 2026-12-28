// tests/native/homeInvite.test.tsx — what home says about the others: a friend's invitation, and a server that does not answer.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
let mockFocused = true;
jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args), replace: jest.fn(), back: jest.fn() },
  useIsFocused: () => mockFocused,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
}));

import { keepWay } from '@/components/rooms/way';
import HomeScreen from '@/app/index';
import { useBanner } from '@/context/NotificationContext';
import { useInvites } from '@/context/SocketContext';
import * as feedback from '@/lib/device/feedback';
import { t } from '@/lib/i18n';
import { setMotion } from './harness/env';
import { renderApp, renderAppHook } from './harness/renderApp';
import { route, unreachable } from './mocks/http';

const HIDDEN = { includeHiddenElements: true };
const INVITE = { id: 'i1', fromUsername: 'Dita', roomCode: 'ABC123', createdAt: '2026-10-01T10:00:00.000Z' };
const hero = () => String(screen.getByTestId('home-hero', HIDDEN).props.accessibilityLabel);

/** Home over the app's own invitations and banner, signed in. */
const mount = () =>
  renderAppHook(() => ({ ...useInvites(), banner: useBanner().notification }), {
    user: { id: 'home-1', username: 'Arta', tutorialSeenAt: new Date().toISOString() },
    wrap: (probe) => (
      <>
        {probe}
        <HomeScreen />
      </>
    ),
  });

beforeEach(async () => {
  mockPush.mockClear();
  mockFocused = true;
  await setMotion('on');
});

describe("a friend's invitation on home", () => {
  it('stands in front as whose it is, with the way in on the one button and a room of my own beside it', async () => {
    route('GET', '/api/friends/invites', { body: [INVITE] });
    const r = await mount();

    await waitFor(() => expect(hero()).toBe(`${t('home.inviteJoin')}. ${t('home.inviteWaiting', { name: 'Dita' })}`));
    expect(screen.getByTestId('home-invite').props.accessibilityLabel).toBe(t('home.inviteWaiting', { name: 'Dita' }));
    expect(screen.getByTestId('home-guest', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('home-own-room')).toBeTruthy();
    // The other three ways to play are still one tap away.
    expect(screen.getAllByTestId('home-mode-tile')).toHaveLength(3);

    expect(screen.getByTestId('home-not-now')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('home-hero')));
    expect(r.result.current.accepted).toBe('ABC123');
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/(online)', { inTransition: true }));
    await r.unmount();
  });

  it('that comes while home is in front brings its card forward, and no banner says it again', async () => {
    keepWay('online');
    const r = await mount();
    await waitFor(() => expect(hero()).toBe(t('quickmatch.title')));
    route('GET', '/api/friends/invites', { body: [INVITE] });
    await r.socket().deliver('friend:invite', { from: 'Dita', roomCode: 'ABC123' });

    await waitFor(() => expect(hero()).toContain(t('home.inviteWaiting', { name: 'Dita' })));
    expect(r.result.current.banner).toBeNull();
    route('DELETE', '/api/friends/invites/ABC123', { body: {} });
    route('GET', '/api/friends/invites', { body: [] });
    await act(async () => fireEvent.press(screen.getByTestId('home-not-now')));
    await waitFor(() => expect(screen.queryByTestId('home-invite')).toBeNull());
    await r.unmount();
  });

  it('that comes while the settings stand over home is said by a banner, since home is not what is seen', async () => {
    keepWay('online');
    const r = await mount();
    await waitFor(() => expect(hero()).toBe(t('quickmatch.title')));
    await act(async () => fireEvent.press(screen.getByTestId('home-account-settings')));
    expect(mockPush).toHaveBeenCalledWith('/settings', { inTransition: true });
    mockFocused = false;
    await r.rerender();
    route('GET', '/api/friends/invites', { body: [INVITE] });
    await r.socket().deliver('friend:invite', { from: 'Dita', roomCode: 'ABC123' });

    await waitFor(() => expect(r.result.current.banner?.type).toBe('game_invite'));
    expect(r.result.current.banner?.brief).toBe(t('home.inviteWaiting', { name: 'Dita' }));
    await r.unmount();
  });
});

describe('a server that does not answer', () => {
  it('is called that, leaves what needs no server in front, and asks nobody to sign in', async () => {
    const view = await renderApp(<HomeScreen />, { me: unreachable });

    await waitFor(() => expect(screen.getByLabelText(`${t('home.serverSilent')}. ${t('offlineBanner.homeBody')}`)).toBeTruthy());
    expect(hero()).toBe(t('lobby.titleVsBot'));
    expect(screen.queryByText(t('auth.tabLogin'), HIDDEN)).toBeNull();
    expect(screen.queryByText(t('home.playOnlineSignedOut'), HIDDEN)).toBeNull();
    await view.unmount();
  });

  it('answers a press on a card that needs it, which stays where it is and is still told as unavailable', async () => {
    const event = jest.spyOn(feedback, 'event');
    const view = await renderApp(<HomeScreen />, { me: unreachable });
    const online = await screen.findByLabelText(`${t('quickmatch.title')}. ${t('home.serverSilent')}`);

    event.mockClear();
    mockPush.mockClear();
    expect(online).toBeDisabled();
    await act(async () => fireEvent(online, 'responderRelease'));
    expect(event.mock.calls).toEqual([[[{ kind: 'reject' }]]]);
    expect(hero()).toBe(t('lobby.titleVsBot'));
    expect(mockPush).not.toHaveBeenCalled();
    event.mockRestore();
    await view.unmount();
  });

  it('is still what the outgoing card says until its words have faded', async () => {
    await setMotion('off');
    const view = await renderApp(<HomeScreen />, { me: unreachable });
    await screen.findByTestId('home-offline-banner');
    const plain = () => screen.queryByText(t('home.modeBotsLine'), HIDDEN);

    await act(async () => fireEvent.press(screen.getByLabelText(t('lobby.titlePassPlay'))));
    expect(hero()).toBe(t('lobby.titlePassPlay'));
    expect(plain()).toBeNull();
    await waitFor(() => expect(plain()).toBeTruthy());
    await view.unmount();
  });
});
