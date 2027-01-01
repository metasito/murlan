// tests/native/roomMatchmakingToggle.test.tsx — who takes the empty places: the one button on a
// table of one's own and the choice it follows, and the bot switch a table of strangers offers after a wait.
//
// A source scan cannot tell a rendered control from a defined one, and the
// whole point of both is what they emit, so this renders the screen.
import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { fireEvent, act } from '@testing-library/react-native';
import { setWindow } from './harness/env';
import { renderApp } from './harness/renderApp';
import { room } from './harness/wire';
import { route } from './mocks/http';

import { en as locale } from '@/locales/en';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() },
}));

jest.mock('expo-router/react-navigation', () => ({ ...jest.requireActual<object>('expo-router/react-navigation'), usePreventRemove: () => {} }));

// The invite sheet is a plain child the room screen draws on every render of its own, so its
// renders count the screen's without standing in for any state.
let mockRoomScreenRenders = 0;
jest.mock('@/components/rooms/InviteSheet', () =>
  (require('./helpers/renderCounts') as typeof import('./helpers/renderCounts')).renderCounts('@/components/rooms/InviteSheet', ['InviteSheet'], () => {
    mockRoomScreenRenders += 1;
  })
);

const RoomScreen = (require('@/app/(online)/room') as { default: React.ComponentType }).default;
const { BOTS_OFFERED_AFTER_MS } = require('@/components/screens/WaitingRoomScreen') as { BOTS_OFFERED_AFTER_MS: number };
const COUNTDOWN_STEP_MS = 1_000;


const FIND = locale['room.findPlayers'];
const STOP = locale['room.stopSearching'];
const BOTS = locale['room.fillWithBotsA11yLabel'];
const START = locale['lobby.start'];
const INVITE = locale['room.inviteFriendsTitle'];
const fill = (view: Awaited<ReturnType<typeof renderRoom>>, who: 'friends' | 'anyone' | 'bots') => view.getByRole('radio', { name: locale[`room.fill.${who}`] });

async function renderRoom(visibility: 'public' | 'private' = 'private', autoStart = false) {
  route('GET', '/api/friends', { body: [] });
  await setWindow({ width: 390, height: 844 });
  const view = await renderApp(<RoomScreen />, { user: { id: 'host', username: 'Ana' }, online: true, connected: true });
  await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'host', visibility, autoStart }));
  view.socket().reset();
  return view;
}

describe('the host of a room of their own', () => {
  it('waits for friends until the host chooses, and only the button opens the room to players', async () => {
    const view = await renderRoom();
    expect(view.getByRole('button', { name: INVITE })).toBeTruthy();
    expect(view.getByText(locale['room.fillFriends'])).toBeTruthy();
    await fireEvent.press(fill(view, 'anyone'));
    expect(view.socket().sentAs('room:setVisibility')).toEqual([]);
    await fireEvent.press(view.getByRole('button', { name: FIND }));
    expect(view.socket().sentAs('room:setVisibility')).toEqual([expect.objectContaining({ visibility: 'public' })]);
    await view.unmount();
  });

  it('closes an open room by its button, or by choosing anybody but strangers', async () => {
    for (const close of [
      (view: Awaited<ReturnType<typeof renderRoom>>) => view.getByRole('button', { name: STOP }),
      (view: Awaited<ReturnType<typeof renderRoom>>) => fill(view, 'friends'),
      (view: Awaited<ReturnType<typeof renderRoom>>) => fill(view, 'bots'),
    ]) {
      const view = await renderRoom('public');
      await fireEvent.press(close(view));
      expect(view.socket().sentAs('room:setVisibility')).toEqual([expect.objectContaining({ visibility: 'private' })]);
      expect(view.getByRole('button', { name: STOP })).toBeTruthy();
      await view.unmount();
    }
  });

  it('starts with bots at once where they are chosen', async () => {
    const view = await renderRoom();
    await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'host', rankedFor: [], players: seated(2) }));
    await fireEvent.press(fill(view, 'bots'));
    expect(view.getByText(`${locale['room.fillBots_other'].replace('{{count}}', '2')} · ${locale['room.notRanked']}`)).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: START }));
    expect(view.socket().sentAs('room:start')).toEqual([expect.objectContaining({ fillWithBots: true })]);
    await view.unmount();
  });

  it('starts the match once every place is taken', async () => {
    const view = await renderRoom('public');
    await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'host', visibility: 'public', players: seated(4) }));
    expect(view.queryByRole('button', { name: STOP })).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: START }));
    expect(view.socket().sentAs('room:start')).toEqual([expect.objectContaining({ fillWithBots: false })]);
    await view.unmount();
  });

  it('does not start with nobody but a player whose line dropped', async () => {
    const view = await renderRoom('public');
    const [host, guest] = seated(2);
    const seat = (players: ((typeof host) & { away?: true })[]) =>
      view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'host', maxPlayers: 2, players }));
    await seat([host, { ...guest, away: true }]);
    expect(view.queryByRole('button', { name: START })).toBeNull();
    await seat([host, guest]);
    expect(view.getByRole('button', { name: START })).toBeTruthy();
    await view.unmount();
  });

  it('says when bots will be offered, so the wait reads as finite', async () => {
    jest.useFakeTimers();
    try {
      const view = await renderRoom('private', true);
      const hint = (seconds: number) =>
        locale['room.botsComingIn'].replace('{{seconds}}', String(seconds));

      await act(async () => {
        jest.advanceTimersByTime(COUNTDOWN_STEP_MS);
      });
      expect(view.getByText(hint(9))).toBeTruthy();
      // The number never starts a line of its own.
      expect(view.getByText(hint(9)).props.children).toContain('\u00a09');

      await act(async () => {
        jest.advanceTimersByTime(BOTS_OFFERED_AFTER_MS - COUNTDOWN_STEP_MS);
      });
      expect(view.queryByText(hint(0))).toBeNull();
      expect(view.getByRole('switch', { name: BOTS })).toBeTruthy();

      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not offer bots until the host has actually been kept waiting', async () => {
    jest.useFakeTimers();
    try {
      const view = await renderRoom('private', true);
      expect(view.queryByRole('switch', { name: BOTS })).toBeNull();

      await act(async () => {
        jest.advanceTimersByTime(BOTS_OFFERED_AFTER_MS - 1);
      });
      expect(view.queryByRole('switch', { name: BOTS })).toBeNull();

      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(view.getByRole('switch', { name: BOTS, checked: false })).toBeTruthy();

      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('counts down without re-rendering the room screen', async () => {
    jest.useFakeTimers();
    try {
      const view = await renderRoom('private', true);
      const rendersBefore = mockRoomScreenRenders;
      expect(rendersBefore).toBeGreaterThan(0);
      await tick(5);
      expect(view.getByText(hint(5))).toBeTruthy();
      expect(mockRoomScreenRenders).toBe(rendersBefore);
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows no countdown to a player who is not the host', async () => {
    jest.useFakeTimers();
    try {
      route('GET', '/api/friends', { body: [] });
      await setWindow({ width: 390, height: 844 });
      const view = await renderApp(<RoomScreen />, { user: { id: 'guest', username: 'Bo' }, online: true, connected: true });
      await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'host', autoStart: true, players: seated(2, 'guest') }));
      const rendersBefore = mockRoomScreenRenders;
      expect(rendersBefore).toBeGreaterThan(0);
      await tick(5);
      expect(view.queryByText(ANY_COUNTDOWN)).toBeNull();
      expect(mockRoomScreenRenders).toBe(rendersBefore);
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps counting from when the room opened while the table fills and empties again', async () => {
    jest.useFakeTimers();
    try {
      const view = await renderRoom('private', true);
      await tick(3);
      expect(view.getByText(hint(7))).toBeTruthy();

      await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'host', autoStart: true, players: seated(4) }));
      expect(view.queryByText(ANY_COUNTDOWN)).toBeNull();

      await tick(2);
      await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'host', autoStart: true, players: seated(1) }));
      expect(view.getByText(hint(5))).toBeTruthy();

      await tick(5);
      expect(view.getByRole('switch', { name: BOTS })).toBeTruthy();
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});

function hint(seconds: number) {
  return locale['room.botsComingIn'].replace('{{seconds}}', String(seconds));
}

const ANY_COUNTDOWN = new RegExp(
  locale['room.botsComingIn'].replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace('{{seconds}}', '\\d+')
);

async function tick(steps: number) {
  for (let i = 0; i < steps; i++) {
    await act(async () => {
      jest.advanceTimersByTime(COUNTDOWN_STEP_MS);
    });
  }
}

function seated(n: number, second = 'p1') {
  return Array.from({ length: n }, (_, i) => ({
    seatIndex: i,
    userId: i === 0 ? 'host' : i === 1 ? second : `p${i}`,
    username: `P${i}`,
  }));
}

describe('the room screen note about an unrecorded table', () => {
  async function botsOn(players: { seatIndex: number; userId: string; username: string }[]) {
    route('GET', '/api/friends', { body: [] });
    await setWindow({ width: 390, height: 844 });
    const view = await renderApp(<RoomScreen />, { user: { id: 'host', username: 'Ana' }, online: true, connected: true });
    await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'host', players }));
    await fireEvent.press(fill(view, 'bots'));
    return view;
  }
  const NOTE = locale['room.botsUnrecordedNote'];
  const host = { seatIndex: 0, userId: 'host', username: 'Ana' };

  it('says so when one human would sit with three bots', async () => {
    const view = await botsOn([host]);
    expect(view.getByText(NOTE)).toBeTruthy();
    await view.unmount();
  });

  it('stays quiet when two humans would sit with two bots', async () => {
    const view = await botsOn([host, { seatIndex: 1, userId: 'guest', username: 'Besi' }]);
    expect(view.getByRole('button', { name: START })).toBeTruthy();
    expect(view.queryByText(NOTE)).toBeNull();
    await view.unmount();
  });
});

describe('whether the room counts for the ranking', () => {
  const mode = locale['term.mode.freeForAll'];
  const RANKED = locale['room.rankedFormat'].replace('{{mode}}', mode);
  const NOT_RANKED = locale['room.unrankedFormat'].replace('{{mode}}', mode);
  const says = (view: Awaited<ReturnType<typeof renderRoom>>) =>
    view.queryByText(RANKED) ? 'ranked' : view.queryByText(NOT_RANKED) ? 'not ranked' : view.queryByText(mode) ? 'nothing' : 'no format';
  const saysRanked = async (overrides: Parameters<typeof room>[0]) => {
    const view = await renderRoom('private', true);
    await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'host', ...overrides }));
    return view;
  };

  it.each([
    ['counts for its host', { autoStart: true, rankedFor: ['host', 'p2'] }, 'ranked'],
    ['counts for a guest', { autoStart: true, hostUserId: 'p2', rankedFor: ['p2', 'host'] }, 'ranked'],
    ['counts for the others and not for the viewer', { autoStart: true, rankedFor: ['p2', 'p3'] }, 'not ranked'],
    ['counts for nobody', { autoStart: true, rankedFor: [] }, 'not ranked'],
    ['counts by a server that does not say', { autoStart: true }, 'nothing'],
  ] as const)('a room that %s', async (_name, overrides, expected) => {
    const view = await saysRanked({ ...overrides, rankedFor: 'rankedFor' in overrides ? [...overrides.rankedFor] : undefined });
    expect(says(view)).toBe(expected);
    await view.unmount();
  });

  it('stops saying so once its host asks for bots in the empty seats', async () => {
    jest.useFakeTimers();
    try {
      const view = await saysRanked({ autoStart: true, rankedFor: ['host'] });
      expect(says(view)).toBe('ranked');
      await act(async () => {
        jest.advanceTimersByTime(BOTS_OFFERED_AFTER_MS);
      });
      await fireEvent.press(view.getByRole('switch', { name: BOTS }));
      expect(view.getByText(NOT_RANKED)).toBeTruthy();
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});
