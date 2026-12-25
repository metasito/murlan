// tests/native/homeFront.test.tsx — which way to play home has in front follows who is playing: the
// account this device remembers, and then every signing in and out.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { screen } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
}));

jest.mock('@/components/SettingsModal', () => ({ SettingsModal: () => null }));

import HomeScreen from '@/app/index';
import { forgetWay, keepWay } from '@/components/rooms/flightPlan';
import type { AuthUser } from '@/context/AuthContext';
import { t } from '@/lib/i18n';
import { markTutorialSeen } from '@/lib/tutorialSeen';
import { setMotion } from './harness/env';
import { renderApp } from './harness/renderApp';

const ARTA = { id: 'home-front-arta', username: 'Arta', tutorialSeenAt: '2026-01-01T00:00:00.000Z' } as AuthUser;
const front = () => String(screen.getByTestId('home-hero', { includeHiddenElements: true }).props.accessibilityLabel);

describe('the card in front on home', () => {
  beforeEach(async () => {
    forgetWay();
    await setMotion('on');
    await markTutorialSeen(null);
  });

  it('is Online for a player this device remembers, once the server has answered and while it does not', async () => {
    const view = await renderApp(<HomeScreen />, { user: ARTA });
    expect(front()).toBe(t('quickmatch.title'));
    await view.unmount();

    const silent = await renderApp(<HomeScreen />, { user: ARTA, me: () => new Promise(() => {}), booted: false });
    expect(await screen.findByLabelText(new RegExp(`^${ARTA.username}`), { includeHiddenElements: true })).toBeTruthy();
    expect(front()).toBe(t('quickmatch.title'));
    await silent.unmount();
  });

  it('goes to the bots when a player who came back from Online signs out, also on a home opened anew', async () => {
    keepWay('online');
    const view = await renderApp(<HomeScreen />, { user: ARTA });
    // The boot itself is no change of account.
    expect(front()).toBe(t('quickmatch.title'));
    await view.signOut();
    expect(front()).toBe(t('lobby.titleVsBot'));
    await view.rerender(<HomeScreen key="anew" />);
    expect(front()).toBe(t('lobby.titleVsBot'));
    await view.unmount();
  });

  it('goes to Online when a guest who came back from the bots signs in', async () => {
    const view = await renderApp(<HomeScreen />);
    keepWay('offline');
    await view.rerender(<HomeScreen key="back" />);
    expect(front()).toBe(t('lobby.titleVsBot'));
    await view.signIn(ARTA);
    expect(front()).toBe(t('quickmatch.title'));
    await view.rerender(<HomeScreen key="anew" />);
    expect(front()).toBe(t('quickmatch.title'));
    await view.unmount();
  });
});
