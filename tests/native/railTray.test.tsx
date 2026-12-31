// tests/native/railTray.test.tsx — the online table's reactions tray beside what else can close, cover
// or silence it: the settings sheet it is never open with, the match ending under it, and a block. And
// the people whose seats open what can be done about them.
import { afterEach, beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { BackHandler, Platform, Text } from 'react-native';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import type { Card, GameState, Player } from '@/lib/game/gameEngine';
import { PlayerMenu } from '@/components/PlayerMenu';
import { useBanner } from '@/context/NotificationContext';
import { queryClient } from '@/lib/query-client';
import { clearReactions } from '@/lib/reactions';
import { en as locale } from '@/locales/en';
import { aThreePlayed, state } from '../support/game';
import { getAnimatedStyle } from './harness/animatedStyle';
import { setStoredMotion } from './harness/env';
import { renderApp } from './harness/renderApp';
import { room, roundOver, wire } from './harness/wire';
import { httpRequests, route, unreachable, type HttpReply } from './mocks/http';

jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() } }));
jest.mock('expo-router/react-navigation', () => ({ ...jest.requireActual<object>('expo-router/react-navigation'), usePreventRemove: () => {} }));

const OnlineGameScreen = (require('@/app/(online)/game') as { default: React.ComponentType }).default;

const card: Card = { id: '7_hearts', rank: '7', suit: 'hearts', isJoker: false };
const seat = (id: string, name: string): Player => ({ id, name, hand: [card], type: 'human' });
const table: GameState = state({
  players: [seat('player_0', 'Alice'), seat('player_1', 'Carl')],
  lastMove: { seq: 3, kind: 'pass', seat: 1, closedTrick: false },
  playedRanks: aThreePlayed(),
});
const CARL = { fromSeat: 1, userId: 'carl', username: 'Carl' };
const hidden = { includeHiddenElements: true };

/** The device's back button: the newest listener that takes it keeps it from the rest. */
const listeners: (() => boolean | null | undefined)[] = [];
const back = () => act(async () => void [...listeners].reverse().some((listener) => listener() === true));

let blocks: () => HttpReply;
let view: Awaited<ReturnType<typeof renderApp>>;
const mount = async (beside: React.ReactNode = null) => {
  view = await renderApp(
    <>
      <OnlineGameScreen />
      {beside}
    </>,
    { user: { id: 'alice', username: 'Alice' }, online: true, connected: true }
  );
  await view.socket().deliver('game:state', wire(table, 0), () => {});
};
const tray = () => screen.queryByTestId('reaction-panel', hidden);
/** The sheet in reach: one that is closed is still drawn while it fades. */
const sheet = () => (screen.queryByTestId('settings-place', hidden)?.props.pointerEvents === 'none' ? null : screen.queryByTestId('settings-sheet', hidden));
const pressTrayKnob = async () => {
  await fireEvent.press(screen.getByTestId('reaction-trigger', hidden));
};
const pressMenuKnob = async () => {
  await fireEvent.press(screen.getByLabelText(locale['gameTable.settingsA11yLabel'], hidden));
};
const left = () => view.socket().sentAs('room:leave').length;

beforeEach(() => {
  blocks = () => ({ body: [] });
  route('GET', '/api/blocks', () => blocks());
  listeners.length = 0;
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    const listener = handler as unknown as () => boolean;
    listeners.push(listener);
    return { remove: () => void listeners.splice(listeners.indexOf(listener), 1) };
  });
});
afterEach(async () => {
  await act(async () => clearReactions());
  await view.unmount();
  jest.restoreAllMocks();
});

describe('the tray and the settings sheet', () => {
  it('are never open together: the sheet takes the tray away, and the tray does not open over the sheet', async () => {
    await mount();
    await pressTrayKnob();
    expect(tray()).toBeTruthy();
    await pressMenuKnob();
    expect(sheet()).toBeTruthy();
    expect(tray()).toBeNull();

    const knob = screen.getByTestId('reaction-trigger', hidden);
    expect(knob.props.accessibilityState).toMatchObject({ disabled: true, expanded: false });
    await pressTrayKnob();
    expect(tray()).toBeNull();
    expect(sheet()).toBeTruthy();

    await pressMenuKnob();
    expect(sheet()).toBeNull();
    expect(tray()).toBeNull();
    await pressTrayKnob();
    expect(tray()).toBeTruthy();
  });

  it('leave no reach to the sheet on its way out, which comes back as the one that was going and is gone once it has faded', async () => {
    await setStoredMotion('off');
    await mount();
    await pressMenuKnob();
    const going = sheet();
    const place = () => screen.queryByTestId('settings-place', hidden);
    // The fade is short enough for a busy machine to run out between two presses.
    jest.useFakeTimers();
    await pressMenuKnob();
    expect(place()?.props).toMatchObject({ pointerEvents: 'none', accessibilityElementsHidden: true });
    await pressMenuKnob();
    expect(sheet()).toBe(going);
    expect(place()?.props).toMatchObject({ pointerEvents: 'box-none', accessibilityElementsHidden: false });
    // The key's drawn bars stand only while it turns: at rest it is the icon.
    const bars = () => getAnimatedStyle(screen.getByTestId('menu-bars', hidden)).opacity;
    await act(async () => void jest.advanceTimersByTime(1000));
    expect(bars()).toBe(0);
    await pressMenuKnob();
    expect(place()).not.toBeNull();
    await act(async () => void jest.advanceTimersByTime(50));
    expect(bars()).toBe(1);
    await act(async () => void jest.advanceTimersByTime(1000));
    expect(bars()).toBe(0);
    expect(place()).toBeNull();
    jest.useRealTimers();
  });

  it('leave one layer for one Escape', async () => {
    const page = Object.assign(new EventTarget(), { querySelector: () => null, querySelectorAll: () => [], activeElement: null, body: null });
    const g = globalThis as { document?: unknown };
    await mount();
    g.document = page;
    try {
      const escape = () => act(async () => void page.dispatchEvent(Object.assign(new Event('keyup'), { key: 'Escape' })));
      await pressTrayKnob();
      await escape();
      expect(tray()).toBeNull();

      await pressTrayKnob();
      await pressMenuKnob();
      expect([tray(), sheet()].filter(Boolean)).toHaveLength(1);
      await escape();
      expect([tray(), sheet()]).toEqual([null, null]);
      expect(left()).toBe(0);
    } finally {
      delete g.document;
    }
  });

  const android = Platform.OS === 'android' ? it : it.skip;

  android('leave one layer for one Android back, and the table for the next', async () => {
    await mount();
    await pressTrayKnob();
    await pressMenuKnob();
    await back();
    expect([tray(), sheet()]).toEqual([null, null]);
    expect(screen.queryByText(locale['onlineGame.quitConfirmTitle'])).toBeNull();
    await back();
    expect(screen.getByText(locale['onlineGame.quitConfirmTitle'])).toBeTruthy();
  });

  android('keep the back button when the match ends under them', async () => {
    await mount();
    await pressTrayKnob();
    const over: GameState = { ...table, roundOver: true, finishingOrder: ['player_0', 'player_1'] };
    await view.socket().deliver('game:state', wire(over, 1), () => {});
    await view.socket().deliver('game:round_over', roundOver(over, { player_0: 21, player_1: 0 }, { matchOver: true, matchContinues: false, matchWinnerIds: ['player_0'] }));
    expect(tray()).toBeTruthy();
    await back();
    expect(tray()).toBeNull();
    expect(left()).toBe(0);
    await back();
    await waitFor(() => expect(left()).toBe(1));
  });
});

describe('a player this one has blocked', () => {
  const says = async () => {
    await view.socket().deliver('game:phrase', { phrase: 'hello', ...CARL });
    await view.socket().deliver('game:reaction', { emoji: '🔥', ...CARL });
  };
  /** One after the other in the one place a seat has, the phrase again at the end. */
  const heard = async () => {
    await says();
    await waitFor(() => expect(emoji()).toBeTruthy());
    await view.socket().deliver('game:phrase', { phrase: 'hello', ...CARL });
    await waitFor(() => expect(bubble()).toBeTruthy());
    expect(emoji()).toBeNull();
  };
  const bubble = () => screen.queryByTestId('phrase-from-1', hidden);
  const emoji = () => screen.queryAllByTestId('reaction-from-1', hidden).at(-1) ?? null;
  const spoken = () => screen.queryAllByTestId('phrase-status', hidden);

  it('is neither seen nor spoken from the first message of a table opened after the block', async () => {
    blocks = () => ({ body: [{ id: 'carl', username: 'Carl' }] });
    await mount();
    await says();
    await waitFor(() => expect(httpRequests().some((r) => r.path === '/api/blocks')).toBe(true));
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect([bubble(), emoji(), ...spoken()]).toEqual([null, null]);
    await view.socket().deliver('game:phrase', { phrase: 'thanks', fromSeat: 1, userId: 'dora', username: 'Dora' });
    await waitFor(() => expect(bubble()).toBeTruthy());
  });

  it('is not heard while the server has not said who is blocked, and nobody else is', async () => {
    blocks = unreachable as () => HttpReply;
    await mount();
    await says();
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect([bubble(), emoji(), ...spoken()]).toEqual([null, null]);
  });

  it('goes from the glass the moment of the block, whatever the list then answers, and is back once unblocked', async () => {
    route('POST', '/api/blocks/carl', () => {
      blocks = unreachable as () => HttpReply;
      return { body: { ok: true } };
    });
    await mount(<PlayerMenu player={{ id: 'carl', username: 'Carl' }} />);
    await waitFor(() => expect(queryClient.getQueryData(['/api/blocks'])).toEqual([]));
    await heard();

    await fireEvent.press(screen.getByTestId('player-menu', hidden));
    await fireEvent.press(screen.getByLabelText('Block Carl'));
    await fireEvent.press(screen.getByLabelText('Confirm blocking Carl'));
    await waitFor(() => expect(httpRequests().some((r) => r.path === '/api/blocks/carl')).toBe(true));
    await waitFor(() => expect(bubble()).toBeNull());
    expect([bubble(), emoji(), ...spoken()]).toEqual([null, null]);
    await says();
    expect([bubble(), emoji(), ...spoken()]).toEqual([null, null]);

    blocks = () => ({ body: [] });
    await act(async () => void queryClient.setQueryData(['/api/blocks'], []));
    await heard();
  });
});

it('focus mode keeps what the others say off the table, until it is turned off', async () => {
  const says = () => view.socket().deliver('game:phrase', { phrase: 'hello', ...CARL });
  const bubble = () => screen.queryByTestId('phrase-from-1', hidden);
  await mount();
  await pressMenuKnob();
  const focus = () => fireEvent.press(screen.getByTestId(`settings-row-${locale['gameSettingsSheet.focusMode']}`));
  await focus();
  await says();
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(bubble()).toBeNull();
  await focus();
  await says();
  await waitFor(() => expect(bubble()).toBeTruthy());
});

it('a match somebody leaves before anybody has a point stops with no result', async () => {
  await mount();
  const over: GameState = { ...table, roundOver: true, finishingOrder: ['player_0', 'player_1'] };
  await view.socket().deliver('game:state', wire(over, 0), () => {});
  await view.socket().deliver('game:round_over', roundOver(over, { player_0: 0, player_1: 0 }, { roundsPlayed: 1, matchOver: true, matchWinnerIds: [] }));
  expect(screen.getByTestId('match-stopped', hidden)).toBeTruthy();
});

describe('the people whose seats can be pressed', () => {
  const four: GameState = {
    ...table,
    players: [seat('player_0', 'Alice'), seat('player_1', 'Carl'), seat('player_2', 'Dora'), { ...seat('player_3', 'Luan'), type: 'bot' }],
  };
  const ALICE = { seatIndex: 0, userId: 'alice', username: 'Alice' };
  const CARL_SAT = { seatIndex: 1, userId: 'carl', username: 'Carl' };
  const DORA = { seatIndex: 2, userId: 'dora', username: 'Dora' };
  const say = (key: 'playerMenu.openA11yLabel' | 'friends.acceptRequestA11yLabel' | 'playerMenu.reportTitle' | 'playerMenu.reportSendA11yLabel', username: string) => locale[key].replace('{{username}}', username);
  const offered = () => screen.queryAllByTestId(/^seat-key-/, hidden).map((key) => key.props.accessibilityLabel);
  const IDS = ['alice', 'carl', 'dora', undefined];
  const dealt = async (vacated: number | null, held: number | null = null) => {
    const state = wire(four, 0);
    await view.socket().deliver('game:state', { ...state, players: state.players.map((p, i) => ({ ...p, vacated: i === vacated, userId: i === held ? undefined : IDS[i] })) }, () => {});
  };
  const seated = async (players = [ALICE, CARL_SAT, DORA], beside: React.ReactNode = null) => {
    await mount(beside);
    await view.socket().deliver('room:state', room({ status: 'in_progress', players }));
    await dealt(null);
  };
  const openReport = async () => {
    await fireEvent.press(screen.getByLabelText(say('playerMenu.openA11yLabel', 'Carl')));
    await fireEvent.press(screen.getByLabelText(say('playerMenu.reportTitle', 'Carl')));
  };
  const send = () => screen.queryByLabelText(say('playerMenu.reportSendA11yLabel', 'Carl'), hidden);

  it('are the others with an account: not the player, a bot, or a seat a bot has taken over', async () => {
    await seated();
    expect(offered()).toEqual(['Carl', 'Dora'].map((name) => say('playerMenu.openA11yLabel', name)));
    await dealt(2);
    expect(offered()).toEqual([say('playerMenu.openA11yLabel', 'Carl')]);
    await dealt(null);
    expect(offered()).toHaveLength(2);
  });

  it('are everybody with an account to whoever watches, the seat at the foot too, with no roster sent', async () => {
    await mount();
    const state = wire(four, null);
    await view.socket().deliver('game:state', { ...state, roomId: 'watched', viewerSeatIndex: null, players: state.players.map((p, i) => ({ ...p, userId: IDS[i] && `w-${IDS[i]}` })) }, () => {});
    expect(offered()).toEqual(['Alice', 'Carl', 'Dora'].map((name) => say('playerMenu.openA11yLabel', name)));
    expect(screen.getByTestId('seat-key-bottom', hidden)).toBeTruthy();
    const counts = () => screen.getAllByTestId('seat-line', hidden).length;
    expect(counts()).toBe(4);
    await pressMenuKnob();
    await fireEvent.press(screen.getByTestId(`settings-row-${locale['gameSettingsSheet.focusMode']}`));
    expect(counts()).toBe(4);
    expect(screen.queryByTestId('hand-slot', hidden)).toBeNull();
  });

  it('have back one whose seat a bot held until they returned', async () => {
    await seated();
    await dealt(null, 2);
    expect(offered()).toHaveLength(1);
    await dealt(null);
    expect(offered()).toEqual(['Carl', 'Dora'].map((name) => say('playerMenu.openA11yLabel', name)));
  });

  it('send a friend request from their seat, which goes to who is no friend yet', async () => {
    route('GET', '/api/friends', () => ({ body: [{ id: 'dora', username: 'Dora' }] }));
    route('POST', '/api/friends/add', () => ({ body: { ok: true } }));
    await seated();
    const seats = () => screen.queryAllByTestId(/^seat-key-/, hidden);
    const add = (username: string) => screen.queryByLabelText(locale['friends.sendRequestA11yLabel'].replace('{{username}}', username), hidden);
    const seatOf = (username: string) => seats().find((key) => key.props.accessibilityLabel === say('playerMenu.openA11yLabel', username))!;
    expect(seats().map((key) => key.props.accessibilityLabel)).toEqual(['Carl', 'Dora'].map((name) => say('playerMenu.openA11yLabel', name)));

    await fireEvent.press(seatOf('Dora'));
    await waitFor(() => expect(httpRequests().some((r) => r.path === '/api/friends')).toBe(true));
    await waitFor(() => expect(add('Dora')).toBeNull());
    await fireEvent.press(screen.getByTestId('modal-backdrop', hidden));

    await fireEvent.press(seatOf('Carl'));
    await fireEvent.press(add('Carl')!);
    await waitFor(() => expect(screen.getByText(locale['friends.requestSentTitle'], hidden)).toBeTruthy());
    expect(httpRequests().find((r) => r.path === '/api/friends/add')?.body).toEqual({ username: 'Carl' });

    await dealt(1);
    expect(seats()).toHaveLength(1);
  });

  it('accept from their seat whoever already asked', async () => {
    route('GET', '/api/friends', () => ({ body: [] }));
    route('GET', '/api/friends/requests', () => ({ body: [{ id: 'r1', userId: 'carl', username: 'Carl', createdAt: new Date(0).toISOString() }] }));
    route('POST', '/api/friends/accept/r1', () => ({ body: { ok: true } }));
    await seated();
    const seat = screen.queryAllByTestId(/^seat-key-/, hidden).find((key) => key.props.accessibilityLabel === say('playerMenu.openA11yLabel', 'Carl'))!;
    await fireEvent.press(seat);
    await fireEvent.press(await screen.findByLabelText(say('friends.acceptRequestA11yLabel', 'Carl'), hidden));
    await waitFor(() => expect(screen.getByText(locale['notifications.friendAcceptedTitle'], hidden)).toBeTruthy());
    expect(httpRequests().some((r) => r.path === '/api/friends/accept/r1')).toBe(true);
    expect(httpRequests().some((r) => r.path === '/api/friends/add')).toBe(false);
  });

  it('are not asked twice, and not at all once blocked', async () => {
    blocks = () => ({ body: [{ id: 'dora', username: 'Dora' }] });
    route('GET', '/api/friends/sent', () => ({ body: [{ id: 'r2', userId: 'carl', username: 'Carl', createdAt: new Date(0).toISOString() }] }));
    await seated();
    const press = (username: string) => fireEvent.press(screen.queryAllByTestId(/^seat-key-/, hidden).find((key) => key.props.accessibilityLabel === say('playerMenu.openA11yLabel', username))!);
    const add = (username: string) => screen.queryByLabelText(locale['friends.sendRequestA11yLabel'].replace('{{username}}', username), hidden);
    await press('Carl');
    await waitFor(() => expect(screen.getByText(locale['friends.requestSentTitle'], hidden)).toBeTruthy());
    expect(add('Carl')).toBeNull();
    await fireEvent.press(screen.getByTestId('modal-backdrop', hidden));
    await press('Dora');
    expect(screen.queryByText(locale['friends.requestSentTitle'], hidden)).toBeNull();
    expect(add('Dora')).toBeNull();
  });

  it('are reported by their account from a dialog over the table, and the match goes on', async () => {
    route('POST', '/api/player-reports/carl', () => ({ body: { ok: true } }));
    await seated();
    await openReport();
    await fireEvent.press(send()!);
    await waitFor(() => expect(screen.getByText(locale['playerMenu.reportedTitle'], hidden)).toBeTruthy());
    expect(httpRequests().some((r) => r.path === '/api/player-reports/carl')).toBe(true);
    expect(send()).toBeNull();
    expect(left()).toBe(0);
  });

  it('are told of a report that failed over the dialog, not on the table under it', async () => {
    route('POST', '/api/player-reports/carl', unreachable);
    await seated();
    await openReport();
    await fireEvent.press(send()!);
    const said = () => within(screen.getByTestId('modal-orientation-root', hidden)).queryByText(locale['common.error'], hidden);
    await waitFor(() => expect(said()).toBeTruthy());
    expect(send()).toBeTruthy();
  });

  it('answer a block with the block, though the report before it is still being thanked for', async () => {
    route('POST', '/api/player-reports/carl', () => ({ body: { ok: true } }));
    route('POST', '/api/blocks/carl', () => ({ body: { ok: true } }));
    await seated();
    await openReport();
    await fireEvent.press(send()!);
    await waitFor(() => expect(screen.getByText(locale['playerMenu.reportedTitle'], hidden)).toBeTruthy());
    await fireEvent.press(screen.getByLabelText(say('playerMenu.openA11yLabel', 'Carl')));
    await fireEvent.press(screen.getByLabelText('Block Carl'));
    expect(within(screen.getByTestId('modal-orientation-root', hidden)).queryByText(locale['playerMenu.reportedTitle'], hidden)).toBeNull();
    await fireEvent.press(screen.getByLabelText('Confirm blocking Carl'));
    await waitFor(() => expect(screen.getByText(locale['playerMenu.blockedTitle'], hidden)).toBeTruthy());
    expect(screen.queryByText(locale['playerMenu.reportedTitle'], hidden)).toBeNull();
  });

  /** Everybody still there agreed to end the match before a round was counted. */
  const stopped = () => view.socket().deliver('game:round_over', roundOver(four, {}, { roundsPlayed: 0, recorded: false, matchOver: true, matchContinues: false }));
  const details = () => screen.getByLabelText(locale['playerMenu.reportDetailsA11yLabel'], hidden);
  it.each([
    ['is won', async () => {
      const over: GameState = { ...four, roundOver: true, finishingOrder: four.players.map((p) => p.id) };
      await view.socket().deliver('game:state', wire(over, 0), () => {});
      await view.socket().deliver('game:round_over', roundOver(over, { player_0: 21 }, { matchOver: true, matchContinues: false, matchWinnerIds: ['player_0'] }));
    }],
    ['stops before a round is counted', stopped],
  ])('keep a report being written while the match %s under it, and can still be closed', async (_, end) => {
    await seated();
    await openReport();
    await fireEvent.changeText(details(), 'half a sentence');
    await end();
    expect(details().props.value).toBe('half a sentence');
    await fireEvent.press(screen.getByTestId('modal-backdrop', hidden));
    await waitFor(() => expect(send()).toBeNull());
  });

  it('are thanked for a report sent once the match has stopped, on the page that is left', async () => {
    const Banner = () => <Text testID="banner">{useBanner().notification?.title}</Text>;
    route('POST', '/api/player-reports/carl', () => ({ body: { ok: true } }));
    await seated(undefined, <Banner />);
    await openReport();
    await stopped();
    await fireEvent.press(send()!);
    await waitFor(() => expect(send()).toBeNull());
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(screen.getByTestId('banner', hidden)).toHaveTextContent(locale['playerMenu.reportedTitle']);
  });
});
