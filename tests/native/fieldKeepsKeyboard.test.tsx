// tests/native/fieldKeepsKeyboard.test.tsx — a field that is pressed gets its keyboard and keeps it. Making room for the
// keyboard changed the order the form's lines are drawn in, so a phone took the name's field out of the page and put it
// back, and the keyboard went with it: nobody could type a name to sign up with. A browser moves nothing for a `z-index`.
import { describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { DeviceEventEmitter, Dimensions, Platform, StyleSheet, View } from 'react-native';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { AddEmailDialog, ChangePasswordDialog } from '@/components/AccountDialogs';
import { BugForm } from '@/components/BugForm';
import { PlayerSheet } from '@/components/PlayerMenu';
import { useKeyboardLeaves } from '@/lib/device/keyboard';
import { en } from '@/locales/en';
import { setWindow } from './harness/env';
import { queriesSettled, renderApp } from './harness/renderApp';
import { room } from './harness/wire';
import { movedFrom, nativePlace } from './helpers/nativePlace';
import { route } from './mocks/http';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canGoBack: () => true },
  usePathname: () => '/',
  useSegments: () => ['(online)'],
  useLocalSearchParams: () => ({}),
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
  useFocusEffect: (on: () => void) => (require('react') as typeof React).useEffect(on, [on]),
}));
jest.mock('expo-router/react-navigation', () => ({ ...jest.requireActual<object>('expo-router/react-navigation'), usePreventRemove: () => {} }));

const page = (load: () => unknown) => (load() as { default: React.ComponentType }).default;
const Auth = page(() => require('@/app/auth'));
const Recover = page(() => require('@/app/recover'));
const Verify = page(() => require('@/app/verify-email'));
const Profile = page(() => require('@/app/profile'));
const Friends = page(() => require('@/app/(online)/friends'));
const FriendsRoom = page(() => require('@/app/(online)/index'));
const Waiting = page(() => require('@/app/(online)/room'));

const ANA = { id: 'u1', username: 'Ana' };
const online = { user: ANA, online: true, connected: true };
const HIDDEN = { includeHiddenElements: true };
const noop = () => {};
const fields = () => screen.container.queryAll((node) => node.type === 'TextInput', { deep: true } as never);
const emit = (...names: string[]) => act(async () => names.forEach((name) => void DeviceEventEmitter.emit(name, { endCoordinates: { height: 210, screenY: Dimensions.get('window').height - 210 } })));

/** Presses every field there is in turn, and says which of them were moved while their keyboard came up. */
async function pressed(count: number): Promise<string[]> {
  const all = fields();
  expect(all).toHaveLength(count);
  const lost: string[] = [];
  for (const field of all) {
    const name = String(field.props.accessibilityLabel);
    if (!field.props.disableFullscreenUI) lost.push(`${name}: Android covers the page with an editor of its own`);
    const { textAlignVertical, padding } = StyleSheet.flatten(field.props.style);
    if (textAlignVertical !== (field.props.multiline ? 'top' : 'center') || padding === undefined) lost.push(`${name}: Android sets its words where no other phone does`);
    const before = nativePlace(field);
    await fireEvent(field, 'focus', { nativeEvent: {} });
    await emit('keyboardWillShow', 'keyboardDidShow');
    lost.push(...movedFrom(before, nativePlace(field)).map((how) => `${name}: ${how}`));
    await fireEvent(field, 'blur', { nativeEvent: {} });
    await emit('keyboardWillHide', 'keyboardDidHide');
  }
  return lost;
}

describe('the check itself', () => {
  const Row = ({ up }: { up: boolean }) => (
    <View>
      <View testID="a" style={up ? null : { zIndex: 1 }} />
      <View testID="b" style={{ zIndex: 0 }} />
    </View>
  );
  it.each([['a', 'b'], ['b', 'a']])('sees the order of %s and %s change', async (id) => {
    const { rerender } = await render(<Row up={false} />);
    const before = nativePlace(screen.getByTestId(id));
    await rerender(<Row up={false} />);
    expect(movedFrom(before, nativePlace(screen.getByTestId(id)))).toEqual([]);
    await rerender(<Row up />);
    expect(movedFrom(before, nativePlace(screen.getByTestId(id))).length).toBeGreaterThan(0);
  });
});

// Wide enough for the fields to stand side by side over the keyboard, and not.
describe.each([[874, 402], [568, 320]])('no field is moved as its keyboard comes up, at %s by %s', (width, height) => {
  const answered = () => {
    route('GET', '/api/friends', { body: ['Dita', 'Besi'].map((username, i) => ({ id: `f${i}`, username, lastSeen: null })) });
    for (const path of ['/api/friends/requests', '/api/friends/sent', '/api/replays', '/api/stats/achievements', '/api/stats/history']) route('GET', path, { body: [] });
  };
  const SCREENS: [string, number, () => Promise<unknown>][] = [
    ['signing in', 2, () => renderApp(<Auth />)],
    ['signing up, from signing in', 3, async () => {
      await renderApp(<Auth />);
      await fireEvent.press(screen.getByRole('tab', { name: en['auth.tabRegister'] }));
    }],
    ['asking for a new password', 1, () => renderApp(<Recover />)],
    ['typing the code from the e-mail', 2, () => renderApp(<Verify />, { user: { ...ANA, email: 'a@b.al' } as typeof ANA })],
    ['a new friend', 1, async () => {
      await renderApp(<Friends />, online);
      await queriesSettled();
      await fireEvent.press(screen.getByRole('button', { name: en['friends.sectionAddFriend'] }));
    }],
    ["a room's code", 1, () => renderApp(<FriendsRoom />, online)],
    ['a new name', 1, async () => {
      await renderApp(<Profile />, online);
      await fireEvent.press(screen.getByRole('button', { name: en['profile.renameA11yLabel'], ...HIDDEN }));
    }],
    ['a friend to ask to the room', 1, async () => {
      const view = await renderApp(<Waiting />, online);
      await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'u1', players: [{ seatIndex: 0, userId: 'u1', username: 'Ana' }] }));
      await fireEvent.press(view.getAllByRole('button', { name: en['room.invite'] })[0]);
    }],
    ['another password', 2, () => renderApp(<ChangePasswordDialog open onClose={noop} />, { user: ANA })],
    ['an e-mail address', 1, () => renderApp(<AddEmailDialog open onClose={noop} onAdded={noop} />, { user: ANA })],
    ['what went wrong', 1, () => renderApp(<BugForm text="" onText={noop} onSent={noop} onBack={noop} />)],
    ['a report of a player', 1, () => renderApp(<PlayerSheet player={{ id: 'p2', username: 'Dita' }} step="report" onStep={noop} />, { user: ANA })],
  ];
  it.each(SCREENS)('%s', async (_, count, open) => {
    answered();
    await setWindow({ width, height, fontScale: 1 });
    await open();
    await queriesSettled();
    expect(await pressed(count)).toEqual([]);
  });
});

// The numbers of an Android phone 411 points high, 24 of them its navigation bar, and of an iPhone that cross-fades its keyboard.
it.each([['android', { height: 237, screenY: 150 }, 150], ['ios', { height: 237, screenY: 0 }, 174]] as const)('the page ends where the keyboard starts, on %s', async (os, endCoordinates, to) => {
  const was = jest.replaceProperty(Platform, 'OS', os);
  await setWindow({ width: 914, height: 411, fontScale: 1 });
  const { result } = await renderHook(() => useKeyboardLeaves());
  await act(async () => ['keyboardWillShow', 'keyboardDidShow'].forEach((name) => void DeviceEventEmitter.emit(name, { endCoordinates })));
  expect(result.current).toEqual({ from: 0, to });
  was.restore();
});
