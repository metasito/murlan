// tests/native/leaderboardScreen.test.tsx — the viewer's own rating on the
// ladder says when it is loading or failed, and a finished round refreshes it.
import { describe, it, expect, beforeEach } from '@jest/globals';
import React from 'react';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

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
  const PROVISIONAL = { season: '2026-08', rating: 1000, rounds: 5, provisional: true };
  const ladder = (names: string[]) => names.map((username, i) => ({ userId: username === 'Ana' ? 'u1' : `f${i}`, username, rank: i + 1, rating: 1500 - i }));

  it("names the viewer once where their own row is in sight, on the podium or in the list", async () => {
    route('GET', ME, { body: PROVISIONAL });
    for (const names of [['Ana', 'Bora'], ['Bora', 'Drin', 'Era', 'Ana', 'Gent']]) {
      queryClient.clear();
      route('GET', '/api/ratings/leaderboard', { body: ladder(names) });
      const view = await show();
      await settled(view, '/api/ratings/leaderboard', locale['ladder.loadingA11yLabel']);
      await settled(view, ME, locale['ladder.meLoadingA11yLabel']);
      expect(view.getAllByText('Ana', { includeHiddenElements: true })).toHaveLength(1);
      expect(view.getAllByLabelText(locale['ladder.whatCountsA11yLabel'])).toHaveLength(1);
      await view.unmount();
    }
  });

  it("keeps the viewer at the foot of a list they are far down in", async () => {
    route('GET', ME, { body: PROVISIONAL });
    route('GET', '/api/ratings/leaderboard', { body: ladder([...Array.from({ length: 30 }, (_, i) => `Player${i}`), 'Ana']) });
    const view = await show();
    await setWindow({ width: 390, height: 844, fontScale: 1 });
    await settled(view, '/api/ratings/leaderboard', locale['ladder.loadingA11yLabel']);
    await settled(view, ME, locale['ladder.meLoadingA11yLabel']);
    const own = { includeHiddenElements: true };
    expect(view.getAllByText('Ana', own)).toHaveLength(1);
    const list = view.getByTestId('ladder-list');
    expect(within(list).queryByText('Ana', own)).toBeNull();
    const height = StyleSheet.flatten(list.props.style).maxHeight as number;
    const all = (31 - 3) * 54;
    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: all - height }, contentSize: { width: 300, height: all }, layoutMeasurement: { width: 300, height } } });
    expect(view.getAllByText('Ana', own)).toHaveLength(1);
    expect(within(view.getByTestId('ladder-list')).getByText('Ana', own)).toBeTruthy();
    await view.unmount();
  });

  it('sets the names of the list in one size and one too long for it on two lines, with a figure beside every one', async () => {
    route('GET', ME, { body: PROVISIONAL });
    for (const [long, window] of [['Era', { width: 390, height: 844 }], ['Bardhyl-Kastrioti-i-Shkodres', { width: 390, height: 844 }], ['Bardhyl-Kastrioti-i-Shkodres', { width: 667, height: 375 }]] as const) {
      queryClient.clear();
      route('GET', '/api/ratings/leaderboard', { body: ladder(['A1', 'A2', 'A3', 'Drin', long, 'Gent', 'Besa']) });
      const view = await show();
      await setWindow({ ...window, fontScale: 1 });
      await settled(view, '/api/ratings/leaderboard', locale['ladder.loadingA11yLabel']);
      await settled(view, ME, locale['ladder.meLoadingA11yLabel']);
      const list = within(view.getByTestId('ladder-board'));
      const drawn = (name: string) => {
        const { numberOfLines, style } = list.getByText(name, { includeHiddenElements: true }).props;
        return { lines: numberOfLines, size: StyleSheet.flatten(style).fontSize };
      };
      for (const name of ['Drin', 'Gent', 'Besa', 'Ana']) expect(drawn(name)).toEqual({ lines: 1, size: 16 });
      expect(drawn(long)).toEqual(long === 'Era' ? { lines: 1, size: 16 } : { lines: 2, size: 12 });
      expect(view.getByLabelText(new RegExp(`^5: ${long}, `))).toBeTruthy();
      expect(list.queryAllByTestId('figure', { includeHiddenElements: true })).toHaveLength(5);
      await view.unmount();
    }
  });

  it('says under the name why the viewer has no place yet', async () => {
    route('GET', ME, { body: { ...PROVISIONAL, rounds: 2 } });
    route('GET', '/api/ratings/leaderboard', { body: ladder(['A1', 'A2', 'A3', 'Drin']) });
    const view = await show();
    await setWindow({ width: 390, height: 844, fontScale: 1 });
    await settled(view, ME, locale['ladder.meLoadingA11yLabel']);
    expect(within(view.getByTestId('ladder-mine')).getByText(locale['ladder.provisionalShort'], { includeHiddenElements: true })).toBeTruthy();
    await view.unmount();
  });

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
    expect(view.getByLabelText('2: Ana (you), rating 1400')).toBeTruthy();
    expect(view.getByLabelText('1: Bora, rating 1500')).toBeTruthy();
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
    const reportBora = locale['playerMenu.reportTitle'].replace('{{username}}', 'Bora');
    expect(view.queryByLabelText(reportBora)).toBeNull();
    await act(async () => {
      fireEvent.press(view.getByLabelText(menuOf('Bora')));
    });
    expect(view.getByLabelText(reportBora)).toBeTruthy();
    await view.unmount();
  });
});
