// tests/native/leaderboardScreen.test.tsx — the viewer's own rating on the
// ladder says when it is loading or failed, and a finished round refreshes it.
import { describe, it, expect, beforeEach } from '@jest/globals';
import React from 'react';
import { act, fireEvent, waitFor } from '@testing-library/react-native';

import { en as locale } from '@/locales/en';
import { queryClient } from '@/lib/query-client';
import { setWindow } from './harness/env';
import { renderApp } from './harness/renderApp';
import { httpRequests, route } from './mocks/http';

const LeaderboardScreen = require('@/app/(online)/leaderboard').default as React.ComponentType;

const ME = '/api/ratings/me';
const asked = (path: string) => httpRequests().filter((r) => r.method === 'GET' && r.path === path).length;
// Idle alone also matches a query mounted but not yet fetching, which still shows the spinner.
// A settled query is not yet a rendered screen: the spinner can outlive it by a commit.
const settled = (view: { queryByLabelText(label: string): unknown }, path: string, loadingLabel: string) =>
  waitFor(() => {
    const state = queryClient.getQueryState([path]);
    expect(state?.status).not.toBe('pending');
    expect(state?.fetchStatus).toBe('idle');
    expect(view.queryByLabelText(loadingLabel)).toBeNull();
  });
const show = async () => {
  await setWindow({ width: 390, height: 844 });
  return renderApp(<LeaderboardScreen />, { user: { id: 'u1', username: 'Ana' } });
};

beforeEach(() => {
  route('GET', '/api/ratings/leaderboard', { body: [] });
});

describe("the viewer's own rating", () => {
  it('says it is loading', async () => {
    route('GET', ME, () => new Promise(() => {}));
    const view = await show();
    expect(view.getByLabelText(locale['ladder.meLoadingA11yLabel'])).toBeTruthy();
    await view.unmount();
  });

  it('says it failed, and retries', async () => {
    route('GET', ME, { status: 500 });
    const view = await show();
    await settled(view, ME, locale['ladder.meLoadingA11yLabel']);
    const before = asked(ME);
    await fireEvent.press(view.getByLabelText(locale['ladder.meRetryA11yLabel']));
    expect(asked(ME)).toBe(before + 1);
    await view.unmount();
  });

  it('keeps a rating it has when a refresh fails', async () => {
    route('GET', ME, { body: { season: '2026-08', rating: 1234, rounds: 30, provisional: false } });
    const view = await show();
    await settled(view, ME, locale['ladder.meLoadingA11yLabel']);
    route('GET', ME, { status: 500 });
    await act(() => queryClient.refetchQueries({ queryKey: [ME] }));
    expect(view.getByLabelText(/1234/)).toBeTruthy();
    expect(await view.findByText(locale['common.refreshFailed'])).toBeTruthy();
    await view.unmount();
  });
});

describe('the ladder rows', () => {
  it("says which row is the viewer's own, in words", async () => {
    route('GET', ME, { status: 404 });
    route('GET', '/api/ratings/leaderboard', {
      body: [
        { userId: 'u2', username: 'Bora', rank: 1, rating: 1500 },
        { userId: 'u1', username: 'Ana', rank: 2, rating: 1400 },
      ],
    });
    const view = await show();
    await settled(view, '/api/ratings/leaderboard', locale['ladder.loadingA11yLabel']);
    expect(view.getByLabelText('2: Ana (you), 1400 points')).toBeTruthy();
    expect(view.getByLabelText('1: Bora, 1500 points')).toBeTruthy();
    await view.unmount();
  });

  it("opens Report and Block on another player's row, never on the viewer's own", async () => {
    route('GET', ME, { status: 404 });
    route('GET', '/api/ratings/leaderboard', {
      body: [
        { userId: 'u2', username: 'Bora', rank: 1, rating: 1500 },
        { userId: 'u1', username: 'Ana', rank: 2, rating: 1400 },
      ],
    });
    const view = await show();
    await settled(view, '/api/ratings/leaderboard', locale['ladder.loadingA11yLabel']);
    const menuOf = (username: string) => locale['playerMenu.openA11yLabel'].replace('{{username}}', username);
    expect(view.getAllByTestId('player-menu')).toHaveLength(1);
    expect(view.queryByLabelText(menuOf('Ana'))).toBeNull();
    expect(view.queryByText(locale['playerMenu.report'])).toBeNull();
    await act(async () => {
      fireEvent.press(view.getByLabelText(menuOf('Bora')));
    });
    expect(view.getByText(locale['playerMenu.report'])).toBeTruthy();
    expect(view.getByText(locale['playerMenu.block'])).toBeTruthy();
    await view.unmount();
  });
});
