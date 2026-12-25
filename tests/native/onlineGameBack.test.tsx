// tests/native/onlineGameBack.test.tsx — back during a live online match. The player is still
// seated when the stack pops, so nothing would bring them back and a bot would take over: back
// asks the quit question instead, and steps aside once the match is decided.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { fireEvent, act } from '@testing-library/react-native';
import type { Card, Player } from '@/lib/game/gameEngine';

import { en as locale } from '@/locales/en';
import { state } from '../support/game';
import { renderApp } from './harness/renderApp';
import { roundOver, wire } from './harness/wire';

type Prevented = { data: { action: { type: string } } };
const mockGuard: { prevent: boolean | null; onPrevented: ((e: Prevented) => void) | null } = {
  prevent: null,
  onPrevented: null,
};
const POP: Prevented = { data: { action: { type: 'POP' } } };

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() },
}));

jest.mock('expo-router/react-navigation', () => ({
  ...jest.requireActual<object>('expo-router/react-navigation'),
  usePreventRemove: (prevent: boolean, onPrevented: (e: Prevented) => void) => {
    mockGuard.prevent = prevent;
    mockGuard.onPrevented = onPrevented;
  },
}));

jest.mock('@/components/GameTable', () => {
  const react = require('react') as typeof import('react');
  const rn = require('react-native') as typeof import('react-native');
  return {
    GameTable: (props: { overlays?: (v: object, layout: object, stage: 'play', tray: { open: boolean }) => React.ReactNode }) =>
      react.createElement(rn.View, null, props.overlays ? props.overlays({}, {}, 'play', { open: false }) : null),
  };
});

const OnlineGameScreen = (require('@/app/(online)/game') as { default: React.ComponentType }).default;

const seat = (id: string, name: string): Player => ({ id, name, hand: [] as Card[], type: 'human' });
const live = state({
  players: [seat('player_0', 'Alice'), seat('player_1', 'Carl')],
  currentTurnIndex: 0,
  gameMode: 'free_for_all',
});

const mount = () =>
  renderApp(<OnlineGameScreen />, { user: { id: 'alice', username: 'Alice' }, online: true, connected: true });

beforeEach(() => {
  mockGuard.prevent = null;
  mockGuard.onPrevented = null;
});

describe('back on the live online table', () => {
  it('asks the quit question instead of leaving the stack, and leaves only on confirm', async () => {
    const view = await mount();
    await view.socket().deliver('game:state', wire(live, 0), () => {});
    expect(mockGuard.prevent).toBe(true);

    await act(async () => mockGuard.onPrevented!(POP));
    expect(view.getByText(locale['onlineGame.quitConfirmTitle'])).toBeTruthy();
    expect(view.socket().sentAs('room:leave')).toHaveLength(0);

    await fireEvent.press(view.getByTestId('confirm-accept'));
    expect(view.socket().sentAs('room:leave')).toHaveLength(1);
    await view.unmount();
  });

  it('asks nothing once the session moved to another device, which holds the seat, and asks again back here', async () => {
    const view = await mount();
    await view.socket().deliver('game:state', wire(live, 0), () => {});
    await view.socket().deliver('socket:error', { code: 'SESSION_REPLACED', message: 'x' });
    expect(mockGuard.prevent).toBe(false);

    await fireEvent.press(view.getByLabelText(locale['sessionReplaced.reconnect']));
    expect(mockGuard.prevent).toBe(true);
    expect(view.socket().sentAs('room:leave')).toHaveLength(0);
    await view.unmount();
  });

  it('leaves the room without a question once the match is decided, then lets the router go', async () => {
    const view = await mount();
    await view.socket().deliver('game:state', wire(live, 0), () => {});
    await view.socket().deliver(
      'game:round_over',
      roundOver(live, { player_0: 21, player_1: 0 }, {
        matchOver: true,
        matchContinues: false,
        matchWinnerIds: ['player_0'],
      })
    );
    expect(mockGuard.prevent).toBe(true);

    await act(async () => mockGuard.onPrevented!(POP));
    expect(view.queryByText(locale['onlineGame.quitConfirmTitle'])).toBeNull();
    expect(view.socket().sentAs('room:leave')).toHaveLength(1);
    expect(mockGuard.prevent).toBe(false);
    await view.unmount();
  });
});
