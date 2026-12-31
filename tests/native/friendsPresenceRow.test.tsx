// tests/native/friendsPresenceRow.test.tsx — the friends list pairs a
// colour-only presence dot (Avatar's `online ? Colors.success :
// Colors.textMuted`, no shape or icon difference) with a status text
// ("Online" / "Last seen · X") right beside it — the same non-colour channel
// tests/native/onlineStatusRow.test.tsx already pins for the online lobby's
// header. Disproved by the reviewer: setting `rowSub` to `opacity: 0` in
// components/screens/FriendsScreen.tsx left the full native suite green, 202/202 suites,
// because nothing read the row's resolved style.
import { describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';

import type { TestInstance } from 'test-renderer';
import { setWindow } from './harness/env';
import { queriesSettled, renderApp } from './harness/renderApp';
import { route } from './mocks/http';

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



import FriendsScreen from '@/app/(online)/friends';
import { FriendFigure, lineOf } from '@/components/FriendFigure';


async function mount(watchCode?: string) {
  route('GET', '/api/friends', {
    body: [
      { id: 'f1', username: 'Besi', lastSeen: null, watchCode },
      { id: 'f2', username: 'Ana', lastSeen: '2026-08-20T10:00:00.000Z' },
    ],
  });
  route('GET', '/api/friends/sent', { body: [] });
  await setWindow({ width: 390, height: 844 });
  const view = await renderApp(<FriendsScreen />, { user: { id: 'u1', username: 'Ana' }, online: true, connected: true });
  await view.socket().deliver('friend:online_list', { onlineIds: ['f1'] });
  await queriesSettled();
  return view;
}

/** The row speaks as one button, so its words are hidden from a screen reader and must still be painted. */
function expectPainted(words: RegExp) {
  for (let node = screen.getByText(words, { includeHiddenElements: true }) as TestInstance | null; node; node = node.parent) {
    const style = StyleSheet.flatten(node.props.style) as { opacity?: number; display?: string } | undefined;
    expect(style?.opacity).not.toBe(0);
    expect(style?.display).not.toBe('none');
  }
}

describe('the line under a name', () => {
  // As wide as on a phone lying down, where a second line pushed the keys under it off the page.
  it.each(['Marrë 42 min më parë', 'Ricevuta 42 min fa', 'Dërguar 59 min më parë'])('keeps to one line where a row takes it whole: %s', async (whole) => {
    const [w, between] = [114, 14.9];
    const words = lineOf(w, between, whole, '42 min');
    const view = await renderApp(<FriendFigure name="Fatmir" w={w} between={between} words={words} />);
    expect(screen.getByText(words, { includeHiddenElements: true }).props.numberOfLines).toBe(1);
    await view.unmount();
  });
});

describe('a friend row carries presence by text, not only by the avatar dot', () => {
  it('offers a friend in a match to watch, in the place of an invite', async () => {
    const view = await mount('ABC234');
    expect(screen.queryByLabelText(/invite besi/i)).toBeNull();
    await fireEvent.press(screen.getByLabelText("Watch Besi's match"));
    expect(view.socket().sentAs('room:spectate')).toEqual([expect.objectContaining({ code: 'ABC234' })]);
  });

  it('shows and speaks the online friend’s status text', async () => {
    const r = await mount();
    expectPainted(/online/i);
    expect(screen.getByRole('button', { name: /^Besi, Online\./ })).toBeTruthy();
    await r.unmount();
  });

  it('shows and speaks the offline friend’s last-seen text', async () => {
    const r = await mount();
    expectPainted(/ago/i);
    expect(screen.getByRole('button', { name: /^Ana, Last seen/ })).toBeTruthy();
    await r.unmount();
  });

  it('draws the online dot beside the online friend alone', async () => {
    const r = await mount();
    expect(screen.getAllByTestId('friend-online-mark', { includeHiddenElements: true })).toHaveLength(1);
    await r.unmount();
  });
});
