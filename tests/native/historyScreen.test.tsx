// tests/native/historyScreen.test.tsx — every round the player has: who was at the table,
// which of them can still be watched, and that the list draws more as its end comes near
// and stops at the last one held.
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, push: (...args: unknown[]) => mockPush(...args), replace: jest.fn() },
  useLocalSearchParams: () => ({}),
}));

import React from 'react';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { translate, DEFAULT_LOCALE } from '@/shared/i18n';
import type { TranslationKey, TranslationParams } from '@/shared/i18n';

import { queryClient } from '@/lib/query-client';
import { setWindow } from './harness/env';
import { renderApp } from './harness/renderApp';
import { route } from './mocks/http';

const HistoryScreen = require('@/app/(online)/history').default as React.ComponentType;

const t = (key: string, params?: TranslationParams) =>
  translate(DEFAULT_LOCALE, key as TranslationKey, params);

const HISTORY = '/api/stats/history';

/** Each round is given the seat name its index makes, so a row is identifiable. */
const hands = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `h${i}`,
    userId: 'u1',
    finishedAt: new Date(Date.UTC(2026, 7, 19)).toISOString(),
    gameMode: 'free_for_all',
    placement: 2,
    playerCount: 3,
    points: 1,
    opponents: [],
    participants: [{ name: `Seat${i}`, bot: false }],
    replayId: null,
  }));

/** A row is found by its seats, which live in the row's own label. */
const seats = (names: string) =>
  new RegExp(t('history.with', { names }).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

/** The label a watchable row carries, whatever summary it wraps. */
const WATCH_LABEL = new RegExp(t('history.watchA11yLabel', { summary: '' }));

const scrolledTo = (view: Awaited<ReturnType<typeof renderApp>>, y: number) =>
  fireEvent.scroll(view.getByTestId('history-list'), {
    nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 800, height: 700 }, layoutMeasurement: { width: 800, height: 200 } },
  });

/** The screen once the server has answered `answer` for the player's rounds. */
async function show(answer: { status?: number; body?: unknown }) {
  route('GET', HISTORY, answer);
  await setWindow({ width: 800, height: 600 });
  const view = await renderApp(<HistoryScreen />, { user: { id: 'u1', username: 'Ana' } });
  // Idle alone also matches a query mounted but not yet fetching, which still shows the spinner.
  // A settled query is not yet a rendered screen: the spinner can outlive it by a commit.
  await waitFor(() => {
    const state = queryClient.getQueryState([HISTORY]);
    expect(state?.status).not.toBe('pending');
    expect(state?.fetchStatus).toBe('idle');
    expect(view.queryByLabelText(t('history.loadingA11yLabel'))).toBeNull();
  });
  return view;
}
const rounds = (history: unknown[]) => show({ body: history });

/** A refresh that fails over the rounds already shown. */
async function refreshFails() {
  route('GET', HISTORY, { status: 500 });
  await act(() => queryClient.refetchQueries({ queryKey: [HISTORY] }));
}

beforeEach(() => {
  mockPush.mockClear();
});

describe('the full history screen', () => {
  it("words a round's place with the catalogue ordinal", async () => {
    const view = await rounds(hands(1));
    await act(async () => {});

    expect(view.getByLabelText(new RegExp(`^${t('result.position2')}.*${t('history.with', { names: 'Seat0' })}`))).toBeTruthy();
    await view.unmount();
  });

  it('draws the first rounds, and more of them each time the end comes near', async () => {
    const view = await rounds(hands(30));
    expect(view.getByLabelText(seats('Seat0'))).toBeTruthy();
    expect(view.queryByLabelText(seats('Seat12'))).toBeNull();

    await scrolledTo(view, 0);
    expect(view.queryByLabelText(seats('Seat12'))).toBeNull();
    await scrolledTo(view, 500);
    expect(view.getByLabelText(seats('Seat0'))).toBeTruthy();
    expect(view.getByLabelText(seats('Seat12'))).toBeTruthy();
    expect(view.queryByLabelText(seats('Seat24'))).toBeNull();
    await view.unmount();
  });

  it('ends with the last round held', async () => {
    const view = await rounds(hands(14));
    for (let i = 0; i < 3; i++) await scrolledTo(view, 500);
    expect(view.getAllByLabelText(seats('Seat'))).toHaveLength(14);
    await view.unmount();
  });

  it('says so when there are no rounds at all', async () => {
    const view = await rounds([]);
    await act(async () => {});

    expect(view.getByLabelText(new RegExp(t('history.emptyTitle')))).toBeTruthy();
    await view.unmount();
  });
});

describe('a refresh that fails over rounds already shown', () => {
  it('keeps the rounds and offers a compact retry, not the full error', async () => {
    const view = await rounds(hands(4));
    await refreshFails();
    await view.findByText(t('common.refreshFailed'));

    expect(view.getByLabelText(seats('Seat0'))).toBeTruthy();
    expect(view.queryByText(t('history.errorTitle'))).toBeNull();
    expect(view.getByText(t('common.refreshFailed'))).toBeTruthy();
    expect(view.getByLabelText(t('history.retryA11yLabel'))).toBeTruthy();
    await view.unmount();
  });

  it('shows the full error when there is nothing to fall back on', async () => {
    const view = await show({ status: 500 });
    await act(async () => {});

    expect(view.getByLabelText(new RegExp(`^${t('history.errorTitle')}`))).toBeTruthy();
    expect(view.queryByText(t('common.refreshFailed'))).toBeNull();
    await view.unmount();
  });
});

const hand = (participants: { name: string | null; bot: boolean }[], replayId: string | null = null) => ({ ...hands(1)[0], participants, replayId });

describe('one round of the history', () => {
  it('names who was at the table, bots and humans alike', async () => {
    const view = await rounds([hand([{ name: 'Bea', bot: false }, { name: 'Luan', bot: true }])]);
    expect(view.getByLabelText(seats('Bea, Luan'))).toBeTruthy();
    await view.unmount();
  });

  // The bot and the deleted account are different facts, and the server sends neither
  // sentence: it does not know the reader's language.
  it('names a seat it cannot resolve rather than inventing one', async () => {
    const view = await rounds([hand([{ name: null, bot: true }, { name: null, bot: false }])]);
    expect(view.getByLabelText(seats(`${t('history.botSeat')}, ${t('history.unknownSeat')}`))).toBeTruthy();
    await view.unmount();
  });

  it('says nothing about the table when the row carries no seats', async () => {
    const view = await rounds([hand([])]);
    expect(view.queryByLabelText(new RegExp(`, ${t('history.with', { names: '' })}`))).toBeNull();
    await view.unmount();
  });

  it('offers a watchable round as one labelled control, and plays it', async () => {
    const view = await rounds([hand([{ name: 'Bea', bot: false }], 'r1')]);
    await fireEvent.press(view.getByLabelText(WATCH_LABEL));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/(online)/replay', params: { id: 'r1' } });
    await view.unmount();
  });

  it('gives three long names two lines on a narrow page', async () => {
    const view = await rounds([hand(['MaximilianoRossi22', 'BesaTheGreatOne', 'Valbona'].map((name) => ({ name, bot: false })))]);
    const lines = () => view.getByTestId('history-names', { includeHiddenElements: true }).props.numberOfLines;
    expect(lines()).toBe(1);
    await setWindow({ width: 390, height: 844 });
    expect(lines()).toBe(2);
    await view.unmount();
  });

  it('reports or blocks whoever was at the table, asking which one only where there are several', async () => {
    const person = (name: string, userId: string | null) => ({ name, bot: userId === null, userId });
    const view = await rounds([
      hand([person('Bea', 'u2'), person('Dea', 'u3'), person('Bot', null)], 'r1'),
      { ...hand([person('Luan', 'u4')]), id: 'one' },
      { ...hand([person('Bot', null)]), id: 'none' },
    ]);
    const [several, one, ...rest] = view.getAllByTestId('player-menu');
    expect(rest).toHaveLength(0);

    await fireEvent.press(several!);
    await fireEvent.press(view.getByLabelText(t('playerMenu.openA11yLabel', { username: 'Dea' })));
    expect(view.getByLabelText(t('playerMenu.blockA11yLabel', { username: 'Dea' }))).toBeTruthy();
    expect(view.getByLabelText(t('playerMenu.reportTitle', { username: 'Dea' }))).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
    await fireEvent.press(view.getByLabelText(t('common.close')));

    await fireEvent.press(one!);
    expect(view.getByLabelText(t('playerMenu.blockA11yLabel', { username: 'Luan' }))).toBeTruthy();
    await view.unmount();
  });

  it('offers nothing on a round whose replay is gone', async () => {
    const view = await rounds([hand([{ name: 'Bea', bot: false }])]);
    expect(view.getByLabelText(seats('Bea'))).toBeTruthy();
    expect(view.queryByLabelText(WATCH_LABEL)).toBeNull();
    await view.unmount();
  });
});
