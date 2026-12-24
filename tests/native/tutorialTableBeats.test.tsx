// tests/native/tutorialTableBeats.test.tsx — the Pass, turn-clock and staging beats.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
}));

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

  it('answers an unbeatable single with Pass', async () => {
    const r = await openAt('pass', t('tutorial.beat.pass.title'));
    expect(screen.queryByText(t('tutorial.beat.pass.successNarrative'))).toBeNull();

    await press(screen.getByLabelText(t('tutorial.pass')));

    expect(screen.getByText(t('tutorial.beat.pass.successNarrative'))).toBeTruthy();
    expect(screen.queryByLabelText(t('tutorial.pass'))).toBeNull();
    await r.unmount();
  });

  it("seats the opponent as the table does: the cards held go down with every play, and a pass turns them dark", async () => {
    const r = await openAt('open', t('tutorial.beat.open.title'));
    const seat = () => within(screen.getByTestId('side-seat-left', HIDDEN));
    const held = () => Number(seat().getByTestId('seat-card-count', HIDDEN).props.children[1].props.children);
    const dealt = held();
    expect(seat().queryByTestId('figure-out', HIDDEN)).toBeNull();

    await press(screen.getByTestId('tutorial-card-3_spades'));
    await press(screen.getByLabelText(t('tutorial.playCombination')));
    expect(seat().getByTestId('figure-out', HIDDEN)).toBeTruthy();
    expect(held()).toBe(dealt);

    await press(screen.getByLabelText(t('tutorial.continue')));
    expect(screen.getByText(t('tutorial.beat.respond.title'))).toBeTruthy();
    expect(seat().queryByTestId('figure-out', HIDDEN)).toBeNull();
    expect(held()).toBe(dealt - 1);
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

  it('runs the turn clock under the text', async () => {
    const r = await openAt('clock', t('tutorial.beat.clock.title'));
    expect(screen.getByTestId('key-clock', { includeHiddenElements: true })).toBeTruthy();
    await r.unmount();
  });

  it('says whether a staged selection would go before it is played', async () => {
    const r = await openAt('stage', t('tutorial.beat.stage.title'));
    expect(screen.queryByTestId('tutorial-staged', HIDDEN)).toBeNull();

    await press(screen.getByTestId('tutorial-card-6_hearts'));
    await press(screen.getByTestId('tutorial-card-6_clubs'));
    expect(screen.getByTestId('tutorial-staged', HIDDEN)).toHaveTextContent(/^Not yet: /);
    expect(await screen.findByLabelText(/^Not yet: /)).toBeTruthy();
    expect(screen.queryByTestId('tutorial-staged')).toBeNull();

    await press(screen.getByTestId('tutorial-card-6_hearts'));
    await press(screen.getByTestId('tutorial-card-6_clubs'));
    await press(screen.getByTestId('tutorial-card-9_diamonds'));
    await press(screen.getByTestId('tutorial-card-9_spades'));
    expect(screen.getByTestId('tutorial-staged', HIDDEN)).toHaveTextContent(t('tutorial.stagedReady'));
    expect(await screen.findByLabelText(t('tutorial.stagedReady'))).toBeTruthy();

    await press(screen.getByLabelText(t('tutorial.playCombination')));
    expect(screen.getAllByText(t('tutorial.beat.stage.successNarrative'), HIDDEN)).toBeTruthy();
    expect(await screen.findByLabelText(t('tutorial.beat.stage.successNarrative'))).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await r.unmount();
  });

  it('announces a wrong play as an alert', async () => {
    const r = await openAt('pass', t('tutorial.beat.pass.title'));

    await press(screen.getByTestId('tutorial-card-4_diamonds'));
    await press(screen.getByLabelText(t('tutorial.playCombination')));

    const alert = await screen.findByRole('alert');
    expect(String(alert.props.accessibilityLabel)).not.toBe('');
    await r.unmount();
  });
});
