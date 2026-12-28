// tests/native/friendRecord.test.tsx — tapping a friend shows the rounds the two played together: the
// score, that there is none yet, or that it could not be read. Nothing is asked before the tap.
import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';

import { en as locale } from '@/locales/en';
import { setWindow } from './harness/env';
import { queriesSettled, renderApp } from './harness/renderApp';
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

import FriendsScreen from '@/app/(online)/friends';

const RECORD = '/api/friends/f1/record';
const asked = () => httpRequests().filter((r) => r.path === RECORD).length;
const openRow = () => fireEvent.press(screen.getByRole('button', { name: /^Ana, .*See your rounds together$/ }));

async function mount(username = 'Ana') {
  route('GET', '/api/friends', { body: [{ id: 'f1', username, lastSeen: null }] });
  route('GET', '/api/friends/sent', { body: [] });
  await setWindow({ width: 390, height: 844 });
  const view = await renderApp(<FriendsScreen />, { user: { id: 'u1', username: 'Me' }, online: true });
  await queriesSettled();
  return view;
}

describe('a tap on a friend', () => {
  it('shows who placed better, as one spoken line, and reads it again at the next tap', async () => {
    route('GET', RECORD, { body: { won: 12, lost: 9 } });
    const view = await mount();
    expect(asked()).toBe(0);
    await openRow();
    expect(await screen.findByLabelText('You 12, Ana 9')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'You and Ana' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: locale['common.close'] }));
    expect(screen.queryByLabelText('You 12, Ana 9')).toBeNull();

    route('GET', RECORD, { body: { won: 12, lost: 10 } });
    await openRow();
    expect(await screen.findByLabelText('You 12, Ana 10')).toBeTruthy();
    expect(asked()).toBe(2);
    await view.unmount();
  });

  it('keeps the two sides apart for a friend named like the word for the viewer', async () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    route('GET', RECORD, { body: { won: 3, lost: 1 } });
    const view = await mount(locale['gameShared.you']);
    await fireEvent.press(screen.getByRole('button', { name: /^You, .*See your rounds together$/ }));
    expect(await screen.findByLabelText('You 3, You 1')).toBeTruthy();
    expect(errors.mock.calls.filter(([what]) => String(what).includes('same key'))).toEqual([]);
    errors.mockRestore();
    await view.unmount();
  });

  it('says there is nothing yet rather than showing two zeroes', async () => {
    route('GET', RECORD, { body: { won: 0, lost: 0 } });
    const view = await mount();
    await openRow();
    expect(await screen.findByText(locale['friendRecord.emptyTitle'], { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('friend-record')).toBeNull();
    await view.unmount();
  });

  it.each([
    [{ won: 12, lost: 9 }, 'You 12, Ana 9'],
    [{ won: 0, lost: 0 }, null],
  ])('keeps %j on screen when it cannot be read again', async (body, score) => {
    const shown = () => score ? screen.findByLabelText(score) : screen.findByText(locale['friendRecord.emptyTitle'], { includeHiddenElements: true });
    route('GET', RECORD, { body });
    const view = await mount();
    await openRow();
    await shown();
    await fireEvent.press(screen.getByRole('button', { name: locale['common.close'] }));
    route('GET', RECORD, { status: 500 });
    await openRow();
    expect(await screen.findByText(locale['common.refreshFailed'])).toBeTruthy();
    expect(await shown()).toBeTruthy();
    expect(screen.getByRole('button', { name: locale['friendRecord.retryA11yLabel'] })).toBeTruthy();
    await view.unmount();
  });

  it('says it is loading, then that it failed, and asks again', async () => {
    let answer: (reply: { status: number }) => void = () => {};
    route('GET', RECORD, () => new Promise((resolve) => (answer = resolve)));
    const view = await mount();
    await openRow();
    expect(screen.getByLabelText(locale['friendRecord.loadingA11yLabel'])).toBeTruthy();
    answer({ status: 500 });
    const retry = await screen.findByRole('button', { name: locale['friendRecord.retryA11yLabel'] });
    route('GET', RECORD, { body: { won: 0, lost: 1 } });
    await fireEvent.press(retry);
    expect(await screen.findByLabelText('You 0, Ana 1')).toBeTruthy();
    await view.unmount();
  });

  it('keeps the other things to do in the title row where the friend is away and nothing stands beside them', async () => {
    route('GET', RECORD, { body: { won: 0, lost: 1 } });
    const view = await mount();
    await openRow();
    await screen.findByLabelText('You 0, Ana 1');
    const title = screen.getByRole('header', { name: 'You and Ana' }).parent!;
    expect(title.queryAll((node) => node.props.testID === 'player-menu').length).toBeGreaterThan(0);
    await view.unmount();
  });
});
