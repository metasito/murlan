// tests/native/oneLobby.test.tsx — however many tables come and go, one lobby stands in the stack:
// expo-router's own navigators under the app's group layout, routing and join screen, the server
// driving. A mocked `router` cannot see this: every call it counts is a right one.
import { describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent } from '@testing-library/react-native';
import { ExpoRoot, router, Stack, useNavigationContainerRef } from 'expo-router';
import { inMemoryContext } from 'expo-router/build/testing-library/context-stubs';
import { guardsRoomBack } from '@/context/onlineRouting';
import { useOnlineConnection, useOnlineRoom } from '@/context/onlineGameHooks';
import { useSeatBackGuard } from '@/context/useSeatBackGuard';
import JoinScreen from '@/app/join/[code]';
import OnlineLayout from '@/app/(online)/_layout';
import { en } from '@/locales/en';
import { state } from '../support/game';
import { bannerLog } from './harness/bannerLog';
import { renderApp } from './harness/renderApp';
import { room, wire } from './harness/wire';

const { shown, BannerLog } = bannerLog();
const asked = jest.fn();
const Blank = () => null;
const at = { root: () => undefined as unknown, room: null as ReturnType<typeof useOnlineRoom> | null };

function Root() {
  const container = useNavigationContainerRef();
  React.useEffect(() => {
    at.root = () => container.getRootState();
  }, [container]);
  return <Stack />;
}
/** The hub's screens stay mounted under a table, and are where a table is asked for. */
function Hub() {
  const value = useOnlineRoom();
  React.useEffect(() => {
    at.room = value;
  }, [value]);
  return null;
}
function Room() {
  const { room: held, hasGame, isSpectator } = useOnlineRoom();
  const { rejoinFailed } = useOnlineConnection();
  useSeatBackGuard(guardsRoomBack({ roomId: held?.roomId ?? null, hasGame, isSpectator, rejoinFailed }), asked);
  return null;
}
function Game() {
  useSeatBackGuard(useOnlineRoom().hasGame, asked);
  return null;
}
const TREE = inMemoryContext({
  _layout: Root,
  index: Blank,
  'join/[code]': JoinScreen,
  '(online)/_layout': OnlineLayout,
  '(online)/index': Hub,
  '(online)/friends': Hub,
  '(online)/quickmatch': Hub,
  '(online)/replay': Blank,
  '(online)/leaderboard': Blank,
  '(online)/history': Blank,
  '(online)/room': Room,
  '(online)/game': Game,
});

type Tree = { routes: { name: string; state?: Tree }[] };
type Names = (string | [string, Names])[];
const names = (tree: Tree): Names => tree.routes.map((r) => (r.state ? [r.name, names(r.state)] : r.name));

let accounts = 0;
const boot = async (from = '/') => {
  asked.mockClear();
  const userId = `u${++accounts}`;
  const view = await renderApp(
    <>
      <BannerLog />
      <ExpoRoot context={TREE} location={from} />
    </>,
    { user: { id: userId, username: 'Ana' }, connected: true }
  );
  const seat = (roomId: string, at: Partial<Parameters<typeof room>[0]> = {}) =>
    view.socket().deliver('room:state', room({ roomId, hostUserId: userId, ...at }));
  const deal = (roomId: string, seq: number) =>
    view.socket().deliver('game:state', wire(state(), 0, { roomId, epoch: 1, seq }), () => {});
  const sit = async (roomId: string) => {
    await seat(roomId);
    await view.socket().deliver('game:state', wire(state(), 0, { roomId }), () => {});
  };
  const leave = (to?: 'menu') => act(async () => at.room!.leaveRoom(to));
  return {
    seat,
    deal,
    sit,
    leave,
    openInvite: async () => {
      await view.socket().deliver('friend:invite', { from: 'Besi', roomCode: 'QX7K2M' });
      await act(async () => shown.at(-1)!.onPress!());
    },
    backToMenu: async () => {
      await view.socket().deliver('socket:error', { code: 'SESSION_REPLACED', message: 'x' });
      await fireEvent.press(view.getByLabelText(en['common.backToMenu']));
    },
    connects: () => view.socket().connect.mock.calls.length,
    unmount: view.unmount,
    stack: () => (names(at.root() as Tree)[0] as [string, Names])[1],
    playMatches: async (count: number) => {
      for (let i = 0; i < count; i++) {
        await sit(`r${i}`);
        await leave();
      }
    },
  };
};
const go = (to: string) => act(async () => router.push(to as never));

describe('the stack after a table', () => {
  it.each<[string, string, string[]]>([
    ['the lobby', '/(online)', ['index']],
    ['the friends list', '/(online)/friends', ['friends', 'index']],
  ])('from %s holds one lobby after three matches, and no leave is asked about again', async (_, from, left) => {
    const app = await boot();
    await go(from);
    await app.playMatches(3);
    expect(app.stack()).toEqual(['index', ['(online)', left]]);
    expect(asked).not.toHaveBeenCalled();
    await app.unmount();
  });

  it('left for the menu is the menu alone, and the next table is left for its lobby again', async () => {
    const app = await boot();
    await go('/(online)');
    await app.sit('r1');
    await app.leave('menu');
    expect(app.stack()).toEqual(['index']);
    await go('/(online)');
    await app.playMatches(1);
    expect(app.stack()).toEqual(['index', ['(online)', ['index']]]);
    expect(asked).not.toHaveBeenCalled();
    await app.unmount();
  });

  it('from quick match holds that one screen after three matches', async () => {
    const app = await boot();
    await go('/(online)/quickmatch');
    for (const roomId of ['r1', 'r2', 'r3']) {
      await act(async () => void at.room!.quickmatch(4, 'free_for_all'));
      await app.sit(roomId);
      expect(app.stack()).toEqual(['index', ['(online)', ['game']]]);
      await app.leave();
      expect(app.stack()).toEqual(['index', ['(online)', ['quickmatch']]]);
    }
    await app.unmount();
  });

  it('holds one lobby after a room is left before it starts', async () => {
    const app = await boot();
    await go('/(online)');
    for (const roomId of ['r1', 'r2']) {
      await app.seat(roomId);
      expect(app.stack()).toEqual(['index', ['(online)', ['index', 'room']]]);
      await app.leave();
    }
    expect(app.stack()).toEqual(['index', ['(online)', ['index']]]);
    expect(asked).not.toHaveBeenCalled();
    await app.unmount();
  });

  it('an invite opened over the lobby or the friends list stacks no second lobby', async () => {
    const app = await boot();
    await go('/(online)');
    await go('/(online)');
    expect(app.stack()).toEqual(['index', ['(online)', ['index']]]);
    await go('/(online)/friends');
    await go('/(online)');
    expect(app.stack()).toEqual(['index', ['(online)', ['friends', 'index']]]);
    await app.playMatches(2);
    expect(app.stack()).toEqual(['index', ['(online)', ['friends', 'index']]]);
    await app.unmount();
  });

  it('an invite tapped at a table opens no screen over it: leaving is asked about there', async () => {
    const app = await boot();
    await go('/(online)');
    await app.sit('mine');
    await app.openInvite();
    expect(app.stack()).toEqual(['index', ['(online)', ['index', 'game']]]);
    expect(at.room!.seatElsewhere).toEqual({ at: 'match' });

    await act(async () => at.room!.leaveSeatElsewhere());
    await app.seat('theirs');
    expect(app.stack()).toEqual(['index', ['(online)', ['index', 'room']]]);
    await app.leave();
    expect(app.stack()).toEqual(['index', ['(online)', ['index']]]);
    expect(asked).not.toHaveBeenCalled();
    await app.unmount();
  });

  it.each<[string, string[]]>([
    ['alone', ['/(online)/quickmatch']],
    ['over the lobby', ['/(online)', '/(online)/quickmatch']],
  ])('an invite opened from quick match, %s, leaves one lobby', async (_, screens) => {
    const app = await boot();
    for (const screen of screens) await go(screen);
    await app.openInvite();
    expect(app.stack()).toEqual(['index', ['(online)', ['index']]]);
    await app.seat('theirs');
    await app.leave();
    expect(app.stack()).toEqual(['index', ['(online)', ['index']]]);
    await app.unmount();
  });

  it('a session opened elsewhere goes back to the menu alone, and the online screens connect again', async () => {
    const app = await boot();
    await go('/(online)');
    await app.sit('mine');
    await app.backToMenu();
    expect(app.stack()).toEqual(['index']);
    expect(asked).not.toHaveBeenCalled();
    expect(app.connects()).toBe(0);

    await go('/(online)');
    expect(app.connects()).toBe(1);
    await app.unmount();
  });

  it('a room taken from the results of a finished match stands in their place', async () => {
    const app = await boot();
    await go('/(online)');
    await app.sit('over');
    await app.seat('next');
    expect(app.stack()).toEqual(['index', ['(online)', ['index', 'room']]]);
    expect(asked).not.toHaveBeenCalled();
    await app.unmount();
  });

  it.each([['a waiting room', false], ['the results of a match', true]])(
    'a seat taken back from %s goes to its table and stays there',
    async (_, results) => {
      const app = await boot();
      await go('/(online)');
      await app.seat('left');
      if (results) await app.deal('left', 1);
      const passed: unknown[] = [];
      for (const arrives of [
        () => app.deal('back', 1),
        () => app.seat('left'),
        () => app.seat('back', { status: 'in_progress' }),
        () => app.deal('back', 1),
      ]) {
        await arrives();
        passed.push([app.stack(), at.room!.hasGame]);
      }
      expect(passed).toEqual(Array(4).fill([['index', ['(online)', ['index', 'game']]], true]));
      expect(asked).not.toHaveBeenCalled();
      await app.unmount();
    }
  );

  it('a join link tapped inside the online screens comes back to them', async () => {
    const app = await boot();
    await go('/(online)');
    await go('/join/QX7K2M');
    expect(app.stack()).toEqual(['index', ['(online)', ['index']]]);
    await app.playMatches(1);
    expect(app.stack()).toEqual(['index', ['(online)', ['index']]]);

    await app.sit('live');
    await go('/join/QX7K2M');
    expect(app.stack()).toEqual(['index', ['(online)', ['index', 'game']]]);
    expect(asked).not.toHaveBeenCalled();
    await app.unmount();
  });

  it.each<[string, string, Names]>([
    ['cold', '/join/QX7K2M', []],
    ['from home', '/', ['index']],
  ])('a join link opened %s lands in the one lobby', async (_, from, below) => {
    const app = await boot(from);
    if (from === '/') await go('/join/QX7K2M');
    expect(app.stack()).toEqual([...below, ['(online)', ['index']]]);
    await app.playMatches(2);
    expect(app.stack()).toEqual([...below, ['(online)', ['index']]]);
    await app.unmount();
  });
});
