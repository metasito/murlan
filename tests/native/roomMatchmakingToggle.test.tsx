// tests/native/roomMatchmakingToggle.test.tsx — the room screen's two host
// switches: the one that opens the room to strangers, and the one that fills
// it with bots.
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

// The code card's note is a plain child the room screen draws on every render of its own, so its
// renders count the screen's without standing in for any state.
let mockRoomScreenRenders = 0;
jest.mock('@/components/RoomKindNote', () =>
  (require('./helpers/renderCounts') as typeof import('./helpers/renderCounts')).renderCounts('@/components/RoomKindNote', ['RoomKindNote'], () => {
    mockRoomScreenRenders += 1;
  })
);

const RoomScreen = (require('@/app/(online)/room') as { default: React.ComponentType }).default;
const { BOTS_OFFERED_AFTER_MS } = require('@/components/screens/WaitingRoomScreen') as { BOTS_OFFERED_AFTER_MS: number };
const COUNTDOWN_STEP_MS = 1_000;


const MATCHMAKING = locale['room.fillWithMatchmakingA11yLabel'];
const BOTS = locale['room.fillWithBotsA11yLabel'];

async function renderRoom(visibility: 'public' | 'private' = 'private') {
  route('GET', '/api/friends', { body: [] });
  await setWindow({ width: 390, height: 844 });
  const view = await renderApp(<RoomScreen />, { user: { id: 'host', username: 'Ana' }, online: true, connected: true });
  await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'host', visibility }));
  view.socket().reset();
  return view;
}

/** Who may sit in the empty places is asked behind one of them. */
const openPlaces = (view: Awaited<ReturnType<typeof renderRoom>>) => fireEvent.press(view.getAllByRole('button', { name: locale['room.invite'] })[0]!);

describe('the room screen matchmaking toggle', () => {
  it('reads off the room rather than off a local copy of it', async () => {
    const closed = await renderRoom();
    await openPlaces(closed);
    expect(closed.getByRole('switch', { name: MATCHMAKING, checked: false })).toBeTruthy();
    await closed.unmount();

    const open = await renderRoom('public');
    await openPlaces(open);
    expect(open.getByRole('switch', { name: MATCHMAKING, checked: true })).toBeTruthy();
    await open.unmount();
  });

  it('asks the server to open the room, and to close it again', async () => {
    const view = await renderRoom();
    await openPlaces(view);
    await fireEvent.press(view.getByRole('switch', { name: MATCHMAKING }));
    expect(view.socket().sentAs('room:setVisibility')).toEqual([expect.objectContaining({ visibility: 'public' })]);
    await view.unmount();

    const opened = await renderRoom('public');
    await openPlaces(opened);
    await fireEvent.press(opened.getByRole('switch', { name: MATCHMAKING }));
    expect(opened.socket().sentAs('room:setVisibility')).toEqual([expect.objectContaining({ visibility: 'private' })]);
    await opened.unmount();
  });

  it('says when bots will be offered, so the wait reads as finite', async () => {
    jest.useFakeTimers();
    try {
      const view = await renderRoom();
      const hint = (seconds: number) =>
        locale['room.botsComingIn'].replace('{{seconds}}', String(seconds));

      await act(async () => {
        jest.advanceTimersByTime(COUNTDOWN_STEP_MS);
      });
      expect(view.getByText(hint(29))).toBeTruthy();
      // The number never starts a line of its own.
      expect(view.getByText(hint(29)).props.children).toContain('\u00a029');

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
      const view = await renderRoom();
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
      const view = await renderRoom();
      const rendersBefore = mockRoomScreenRenders;
      expect(rendersBefore).toBeGreaterThan(0);
      await tick(5);
      expect(view.getByText(hint(25))).toBeTruthy();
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
      await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'host', players: seated(2, 'guest') }));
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
      const view = await renderRoom();
      await tick(10);
      expect(view.getByText(hint(20))).toBeTruthy();

      await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'host', players: seated(4) }));
      expect(view.queryByText(ANY_COUNTDOWN)).toBeNull();

      await tick(5);
      await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'host', players: seated(1) }));
      expect(view.getByText(hint(15))).toBeTruthy();

      await tick(15);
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
    await act(async () => {
      jest.advanceTimersByTime(BOTS_OFFERED_AFTER_MS);
    });
    await fireEvent.press(view.getByRole('switch', { name: BOTS }));
    return view;
  }
  const NOTE = locale['room.botsUnrecordedNote'];
  const host = { seatIndex: 0, userId: 'host', username: 'Ana' };

  it('says so when one human would sit with three bots', async () => {
    jest.useFakeTimers();
    try {
      const view = await botsOn([host]);
      expect(view.getByText(NOTE)).toBeTruthy();
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('stays quiet when two humans would sit with two bots', async () => {
    jest.useFakeTimers();
    try {
      const view = await botsOn([host, { seatIndex: 1, userId: 'guest', username: 'Besi' }]);
      expect(view.getByRole('switch', { name: BOTS, checked: true })).toBeTruthy();
      expect(view.queryByText(NOTE)).toBeNull();
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('whether the room counts for the ranking', () => {
  const mode = locale['term.mode.freeForAll'];
  const RANKED = locale['room.rankedFormat'].replace('{{mode}}', mode);
  const NOT_RANKED = locale['room.unrankedFormat'].replace('{{mode}}', mode);
  const says = (view: Awaited<ReturnType<typeof renderRoom>>) =>
    view.queryByText(RANKED) ? 'ranked' : view.queryByText(NOT_RANKED) ? 'not ranked' : view.queryByText(mode) ? 'nothing' : 'no format';
  const saysRanked = async (overrides: Parameters<typeof room>[0]) => {
    const view = await renderRoom();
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
