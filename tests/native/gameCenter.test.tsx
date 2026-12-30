// tests/native/gameCenter.test.tsx — what Game Center is sent, by whom, and that nobody else is asked anything.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, waitFor } from '@testing-library/react-native';

type Say = (event: { id: string | null }) => void;
let mockSay: Say | undefined;
const mockGameCenter = {
  addListener: jest.fn((_name: string, fn: Say) => {
    mockSay = fn;
    return { remove: () => (mockSay = undefined) };
  }),
  authenticate: jest.fn(async () => {}),
  submitScore: jest.fn(async (_score: number, _board: string) => {}),
  reportAchievements: jest.fn(async (_ids: string[]) => {}),
  openDashboard: jest.fn(async () => true),
};
let mockModule: typeof mockGameCenter | null = mockGameCenter;
jest.mock('@/modules/murlan-game-center', () => ({
  __esModule: true,
  get default() {
    return mockModule;
  },
}));
let mockUnder13 = false;
jest.mock('@/lib/device/ageSignal', () => ({ useUnder13: () => mockUnder13 }));

import { queryClient } from '@/lib/query-client';
import { forgetGameCenterSender } from '@/lib/device/gameCenter';
import { markStale, stale } from '@/lib/queries';
import { en } from '@/locales/en';
import type { RatingDto } from '@/shared/http';
import { queriesSettled, renderApp } from './harness/renderApp';
import { httpRequests, route } from './mocks/http';

const LeaderboardScreen = require('@/app/(online)/leaderboard').default as React.ComponentType;

const ANA = { id: 'u1', username: 'Ana' };
const BORA = { id: 'u2', username: 'Bora' };
const RATED: RatingDto = { season: '2026-12', rating: 1040, rounds: 9, provisional: false };
const goal = (id: string, unlocked = true) => ({ id, nameKey: '', descKey: '', unlocked, unlockedAt: null });
const asked = () => httpRequests().filter((r) => /ratings\/me|stats\/achievements/.test(r.path)).length;

const server = (rating: RatingDto, goals: ReturnType<typeof goal>[]) => {
  route('GET', '/api/ratings/me', { body: rating });
  route('GET', '/api/stats/achievements', { body: goals });
};
const signedInAs = (id: string | null) => act(async () => mockSay?.({ id }));
const roundOver = async () => {
  await act(async () => markStale(queryClient, stale.afterRound));
  await queriesSettled();
};

beforeEach(() => {
  mockModule = mockGameCenter;
  mockUnder13 = false;
  mockSay = undefined;
  jest.clearAllMocks();
  server(RATED, [goal('first_win'), goal('duelist', false)]);
  route('GET', '/api/ratings/leaderboard', { body: [] });
});

describe('what is sent', () => {
  it('is the server’s rating and the unlocked goals after a round, and nothing is asked of the server before one', async () => {
    const view = await renderApp(<></>, { user: ANA });
    await signedInAs('G1');
    expect(asked()).toBe(0);
    await roundOver();
    expect(asked()).toBe(2);
    expect(mockGameCenter.submitScore.mock.calls).toEqual([[1040, 'com.metasito.murlan.rating']]);
    expect(mockGameCenter.reportAchievements.mock.calls).toEqual([[['com.metasito.murlan.first_win']]]);

    server({ ...RATED, rating: 1031 }, [goal('first_win'), goal('duelist')]);
    await roundOver();
    expect(mockGameCenter.submitScore).toHaveBeenLastCalledWith(1031, 'com.metasito.murlan.rating');
    expect(mockGameCenter.reportAchievements).toHaveBeenLastCalledWith(['com.metasito.murlan.duelist']);

    await roundOver();
    expect(mockGameCenter.submitScore).toHaveBeenCalledTimes(2);
    expect(mockGameCenter.reportAchievements).toHaveBeenCalledTimes(2);
    await view.unmount();
  });

  it('leaves a provisional rating out', async () => {
    server({ ...RATED, provisional: true }, []);
    const view = await renderApp(<></>, { user: ANA });
    await signedInAs('G1');
    await roundOver();
    expect(mockGameCenter.submitScore).not.toHaveBeenCalled();
    expect(mockGameCenter.reportAchievements).not.toHaveBeenCalled();
    await view.unmount();
  });

  it('waits for a sign-in to Game Center, and what failed goes with the next round', async () => {
    mockGameCenter.reportAchievements.mockRejectedValueOnce(new Error('offline'));
    const view = await renderApp(<></>, { user: ANA });
    await signedInAs(null);
    await roundOver();
    expect(mockGameCenter.submitScore).not.toHaveBeenCalled();
    await signedInAs('G1');
    expect(mockGameCenter.submitScore).toHaveBeenCalledTimes(1);
    server(RATED, [goal('first_win'), goal('purist')]);
    await roundOver();
    expect(mockGameCenter.reportAchievements).toHaveBeenLastCalledWith(['com.metasito.murlan.first_win', 'com.metasito.murlan.purist']);
    await view.unmount();
  });

  it('comes from one account for each Game Center player', async () => {
    const view = await renderApp(<></>, { user: ANA });
    await signedInAs('G1');
    await roundOver();
    await view.signOut();
    await view.signIn(BORA);
    await signedInAs('G1');
    await roundOver();
    expect(mockGameCenter.submitScore).toHaveBeenCalledTimes(1);
    await signedInAs('G2');
    await waitFor(() => expect(mockGameCenter.submitScore).toHaveBeenCalledTimes(2));
    expect(mockGameCenter.reportAchievements).toHaveBeenCalledTimes(2);
    await view.unmount();
  });

  it('passes to the next account once the first is deleted', async () => {
    const view = await renderApp(<></>, { user: ANA });
    await signedInAs('G1');
    await roundOver();
    await forgetGameCenterSender(ANA.id);
    await view.signOut();
    await view.signIn(BORA);
    await signedInAs('G1');
    await roundOver();
    expect(mockGameCenter.submitScore).toHaveBeenCalledTimes(2);
    await view.unmount();
  });
});

it.each([
  ['without the module', () => void (mockModule = null), ANA],
  ['signed out', () => {}, null],
  ['under 13', () => void (mockUnder13 = true), ANA],
])('asks nothing of Game Center or of the server %s', async (_name, set, user) => {
  set();
  const view = await renderApp(<></>, { user });
  await roundOver();
  expect(mockGameCenter.authenticate).not.toHaveBeenCalled();
  expect(asked()).toBe(0);
  await view.unmount();
});

describe('the ranking’s key', () => {
  it('opens the dashboard, and only without the module is not there', async () => {
    const view = await renderApp(<LeaderboardScreen />, { user: ANA });
    await queriesSettled();
    await fireEvent.press(view.getByLabelText(en['ladder.gameCenter']));
    expect(mockGameCenter.openDashboard).toHaveBeenCalledTimes(1);
    mockModule = null;
    await view.rerender(<LeaderboardScreen key="again" />);
    await queriesSettled();
    expect(view.queryByLabelText(en['ladder.gameCenter'])).toBeNull();
    await view.unmount();
  });
});
