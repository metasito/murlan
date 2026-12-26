// tests/native/profileHistoryCard.test.tsx — the profile's key to the rounds played: the last
// places on it, how many rounds stand behind it, and what it does when a refresh fails.
//
// Its own file rather than a describe inside profileForm.test.tsx: a render left un-unmounted
// corrupts every later one in the same file (docs/agents/traps.md).
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: (...args: unknown[]) => mockPush(...args), replace: jest.fn() },
  useLocalSearchParams: () => ({}),
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
}));

import React from 'react';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { translate, DEFAULT_LOCALE } from '@/shared/i18n';
import type { TranslationKey, TranslationParams } from '@/shared/i18n';

import { queryClient } from '@/lib/query-client';
import { setWindow } from './harness/env';
import { queriesSettled, renderApp } from './harness/renderApp';
import { httpRequests, route } from './mocks/http';

const ProfileScreen = require('@/app/profile').default as React.ComponentType;

const t = (key: string, params?: TranslationParams) =>
  translate(DEFAULT_LOCALE, key as TranslationKey, params);


const hand = (id: string) => ({
  id,
  userId: 'u1',
  finishedAt: new Date(Date.UTC(2026, 7, 19)).toISOString(),
  gameMode: 'free_for_all',
  placement: 2,
  playerCount: 3,
  points: 1,
  opponents: [],
  participants: [],
  replayId: null,
});

const hands = (n: number) => Array.from({ length: n }, (_, i) => hand(`h${i}`));
/** The key says how many rounds it opens before it says their places. */
const door = (n: number) => new RegExp(`^${t('history.doorA11yLabel', { n })}`);

async function show(history: unknown[]) {
  const answer = (path: string, body: unknown) => route('GET', path, { body });
  answer('/api/stats/history', history);
  answer('/api/stats/me', {
    userId: 'u1',
    roundsPlayed: history.length,
    roundsWon: 1,
    matchesWon: 1,
    currentStreak: 1,
    bestStreak: 2,
    dailyStreak: 1,
    bombsPlayed: 0,
    updatedAt: new Date().toISOString(),
  });
  answer('/api/ratings/me', { season: '2026-08', rating: 1000, rounds: history.length, provisional: true });
  answer('/api/stats/achievements', []);
  await setWindow({ width: 800, height: 600 });
  const view = await renderApp(<ProfileScreen />, { user: { id: 'u1', username: 'Ana' } });
  await waitFor(() => expect(httpRequests().some((r) => r.path === '/api/stats/history')).toBe(true));
  await queriesSettled();
  return view;
}

beforeEach(() => {
  mockPush.mockClear();
});

describe('the key to the rounds', () => {
  it('is absent for a player with no rounds', async () => {
    const view = await show([]);
    expect(view.queryByTestId('profile-form')).toBeNull();
    await view.unmount();
  });

  it('says how many rounds are behind it and what the last ones came to, and opens them', async () => {
    const view = await show(hands(8));
    const key = view.getByLabelText(door(8));
    expect(key.props.accessibilityLabel).toContain(t('result.position2'));
    await fireEvent.press(key);
    expect(mockPush).toHaveBeenCalledWith('/(online)/history');
    await view.unmount();
  });
});

describe('a failed refresh of the rounds', () => {
  it('keeps the key it has and says only that it could not refresh', async () => {
    const view = await show(hands(1));
    route('GET', '/api/stats/history', { status: 500 });
    await act(() => queryClient.refetchQueries({ queryKey: ['/api/stats/history'] }));
    await view.findByText(t('common.refreshFailed'));

    expect(view.getByLabelText(door(1))).toBeTruthy();
    expect(view.queryByText(t('history.errorTitle'))).toBeNull();
    await view.unmount();
  });
});
