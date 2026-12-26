// tests/native/homeHeroSignedOut.test.tsx — signed out with nothing saved, the hero has to say
// on its face that it leads to signing in (#394). `homeMenuModel` decides that it needs an account;
// what only a render can see is that decision reaching the hero's accessible name.
import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
}));

jest.mock('@/components/SettingsModal', () => ({ SettingsModal: () => null }));

import HomeScreen from '@/app/index';
import { t } from '@/lib/i18n';
import { setMotion } from './harness/env';
import { renderApp } from './harness/renderApp';
import { markTutorialSeen } from '@/lib/tutorialSeen';

describe('the signed-out home screen with nothing saved', () => {
  it('names one hero, the bots, and asks to sign in in one place at a time', async () => {
    await setMotion('on');
    await markTutorialSeen(null);
    const view = await renderApp(<HomeScreen />);

    const heroes = await screen.findAllByTestId('home-hero', { includeHiddenElements: true });
    expect(heroes).toHaveLength(1);
    const name = () => String(screen.getByTestId('home-hero', { includeHiddenElements: true }).props.accessibilityLabel);
    expect(name()).toBe(t('lobby.titleVsBot'));
    expect(screen.getAllByText(t('auth.tabLogin'), { includeHiddenElements: true })).toHaveLength(1);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: `${t('quickmatch.title')}. ${t('home.requiresAccount')}`, includeHiddenElements: true })));
    expect(name()).toContain(t('quickmatch.title'));
    expect(name()).toContain(t('home.playOnlineSignedOut'));
    expect(screen.queryByText(t('auth.tabLogin'), { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByText(t('home.resumeGame'), { includeHiddenElements: true })).toBeNull();

    await view.unmount();
  });
});
