// tests/native/tutorialTableBeats.test.tsx — the lesson's own table: its answers, its clock and its way on.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
}));

import { router } from 'expo-router';
import TutorialScreen from '@/app/tutorial';
import { t } from '@/lib/i18n';
import { TUTORIAL_PROGRESS_KEY } from '@/lib/storageKeys';
import { setMotion, setWindow } from './harness/env';
import { renderApp } from './harness/renderApp';

async function openAt(beatId: string, title: string) {
  await AsyncStorage.setItem(TUTORIAL_PROGRESS_KEY, beatId);
  await setWindow({ width: 390, height: 844 });
  const r = await renderApp(<TutorialScreen />);
  await waitFor(() => expect(screen.getByText(title)).toBeTruthy());
  return r;
}

async function press(el: Parameters<typeof fireEvent.press>[0]) {
  await act(async () => {
    await fireEvent.press(el);
  });
}

const HIDDEN = { includeHiddenElements: true };

beforeEach(() => setMotion('on'));

describe('tutorial beats on the table the player will meet', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('answers an unbeatable single with Pass, and goes on by itself', async () => {
    const r = await openAt('pass', t('tutorial.beat.pass.title'));
    await press(screen.getByLabelText(t('tutorial.pass')));

    expect(screen.getByTestId('tutorial-answer', HIDDEN)).toHaveTextContent(t('tutorial.right'));
    expect(screen.getByTestId('btn-passa').props.accessibilityState).toMatchObject({ disabled: true });
    expect(await screen.findByText(t('tutorial.beat.pair.title'), {}, { timeout: 3000 })).toBeTruthy();
    await r.unmount();
  });

  it("seats the opponent as the table does: the cards held go down with every play, and a pass turns them dark", async () => {
    const r = await openAt('pair', t('tutorial.beat.pair.title'));
    const seat = () => within(screen.getByTestId('side-seat-left', HIDDEN));
    const held = () => Number(seat().getByTestId('seat-card-count', HIDDEN).props.children[1].props.children);
    const before = held();
    expect(seat().queryByTestId('figure-out', HIDDEN)).toBeNull();

    await press(screen.getByTestId('tutorial-card-Q_diamonds'));
    await press(screen.getByTestId('tutorial-card-Q_spades'));
    await press(screen.getByLabelText(t('tutorial.playCombination')));
    expect(seat().getByTestId('figure-out', HIDDEN)).toBeTruthy();
    expect(held()).toBe(before);

    expect(await screen.findByText(t('tutorial.beat.triple.title'), {}, { timeout: 3000 })).toBeTruthy();
    expect(seat().queryByTestId('figure-out', HIDDEN)).toBeNull();
    expect(held()).toBe(before);
    expect(screen.queryByTestId('tutorial-card-Q_spades')).toBeNull();
    await r.unmount();
  });

  it("shows the table's PASSA, answering only where nothing in hand goes", async () => {
    const r = await openAt('respond', t('tutorial.beat.respond.title'));
    expect(screen.getByTestId('btn-passa').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.queryByTestId('btn-passa-surface', HIDDEN)).toBeNull();
    await r.unmount();

    const lesson = await openAt('pass', t('tutorial.beat.pass.title'));
    expect(screen.getByTestId('btn-passa').props.accessibilityState).toMatchObject({ disabled: false });
    expect(screen.getByTestId('btn-passa-surface', HIDDEN)).toBeTruthy();
    await lesson.unmount();
  });

  it("runs the turn's clock where the step is timed", async () => {
    const r = await openAt('respond', t('tutorial.beat.respond.title'));
    expect(screen.getByTestId('key-clock', HIDDEN)).toBeTruthy();
    await r.unmount();
    const untimed = await openAt('pair', t('tutorial.beat.pair.title'));
    expect(screen.queryByTestId('key-clock', HIDDEN)).toBeNull();
    await untimed.unmount();
  });

  it('ends in a real match', async () => {
    const r = await openAt('exchange', t('tutorial.beat.exchange.title'));
    await press(screen.getByTestId('tutorial-card-5_diamonds'));
    expect(screen.getByLabelText(t('tutorial.skipA11yLabel'))).toBeTruthy();
    await press(screen.getByLabelText(t('tutorial.giveback')));
    expect(screen.queryByLabelText(t('tutorial.skipA11yLabel'), { includeHiddenElements: false })).toBeNull();
    expect(screen.getByLabelText(t('tutorial.backA11yLabel'))).toBeTruthy();
    await press(screen.getByLabelText(t('tutorial.beat.exchange.cta')));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/lobby', params: { mode: 'bot', after: 'lesson' } }));
    await r.unmount();
  });

  it('announces a wrong play as an alert', async () => {
    const r = await openAt('pass', t('tutorial.beat.pass.title'));

    await press(screen.getByTestId('tutorial-card-4_hearts'));
    await press(screen.getByLabelText(t('tutorial.playCombination')));

    const alert = await screen.findByRole('alert');
    expect(String(alert.props.accessibilityLabel)).not.toBe('');
    await r.unmount();
  });
});
