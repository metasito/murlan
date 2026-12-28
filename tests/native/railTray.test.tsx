// tests/native/railTray.test.tsx — the online table's reactions tray beside what else can close, cover
// or silence it: the settings sheet it is never open with, the match ending under it, and a block.
import { afterEach, beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { BackHandler, Platform } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { Card, GameState, Player } from '@/lib/game/gameEngine';
import { PlayerMenu } from '@/components/PlayerMenu';
import { queryClient } from '@/lib/query-client';
import { clearReactions } from '@/lib/reactions';
import { en as locale } from '@/locales/en';
import { aThreePlayed, state } from '../support/game';
import { getAnimatedStyle } from './harness/animatedStyle';
import { setStoredMotion } from './harness/env';
import { renderApp } from './harness/renderApp';
import { roundOver, wire } from './harness/wire';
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
    expect(screen.queryByText(locale['onlineGame.quitConfirmBody'])).toBeNull();
    await back();
    expect(screen.getByText(locale['onlineGame.quitConfirmBody'])).toBeTruthy();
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
