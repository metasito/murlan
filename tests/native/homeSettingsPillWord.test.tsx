// tests/native/homeSettingsPillWord.test.tsx — every landscape pill names
// itself.
//
// A source scan cannot see this: `text` is an optional prop, so a pill that
// stops passing one still compiles, still renders, and still carries the right
// accessibility label. Only the rendered tree says whether the word is drawn,
// which is why each assertion reaches inside the pill's own node rather than
// searching the screen.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { screen, within } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
}));

jest.mock('@/components/SettingsModal', () => ({ SettingsModal: () => null }));

let authUser: { id: string; username: string; tutorialSeenAt: string | null } | null = null;
let mockLandscape = true;

jest.mock('@/lib/device/orientation', () => ({
  ...jest.requireActual<object>('@/lib/device/orientation'),
  useIsLandscape: () => mockLandscape,
}));
import HomeScreen from '@/app/index';
import { t } from '@/lib/i18n';
import { setMotion } from './harness/env';
import { renderApp } from './harness/renderApp';

const mount = () => renderApp(<HomeScreen />, { user: authUser });

// The word is drawn inside `a11yHidden()`, and RNTL skips a hidden subtree by
// default — without this every query below is answered by the veil rather than
// by the pill, and reads the same whether the word is there or not.
const HIDDEN = { includeHiddenElements: true } as const;

beforeEach(() => setMotion('on'));

describe('the landscape Settings pill', () => {
  beforeEach(() => {
    mockLandscape = true;
    authUser = null;
  });

  it('carries the Settings word when nobody is signed in', async () => {
    const r = await mount();

    const pill = screen.getByTestId('home-account-settings');
    expect(within(pill).getByText(t('home.settingsA11yLabel'), HIDDEN)).toBeTruthy();

    await r.unmount();
  });

  it('carries it when someone is', async () => {
    authUser = { id: 'u1', username: 'Ana', tutorialSeenAt: new Date().toISOString() };
    const r = await mount();

    const pill = screen.getByTestId('home-account-settings');
    expect(within(pill).getByText(t('home.settingsA11yLabel'), HIDDEN)).toBeTruthy();

    await r.unmount();
  });

  // The word is the same string the pill is already named by, so it must stay
  // hidden from assistive technology: two nodes reading "Settings" is the
  // defect `tests/ui-rules/a11yOneNode.test.ts` exists to refuse.
  it('leaves the pill a single node named Settings', async () => {
    authUser = { id: 'u1', username: 'Ana', tutorialSeenAt: null };
    const r = await mount();

    const pill = screen.getByTestId('home-account-settings');
    expect(pill.props.accessibilityLabel).toBe(t('home.settingsA11yLabel'));
    const word = within(pill).getByText(t('home.settingsA11yLabel'), HIDDEN);
    expect(word.props.accessibilityElementsHidden).toBe(true);
    expect(word.props.importantForAccessibility).toBe('no-hide-descendants');

    await r.unmount();
  });

  // The bottom nav is one row in both orientations, every entry icon over word.
  it('carries the word in portrait too', async () => {
    mockLandscape = false;
    authUser = { id: 'u1', username: 'Ana', tutorialSeenAt: null };
    const r = await mount();

    const pill = screen.getByTestId('home-account-settings');
    expect(within(pill).getByText(t('home.settingsA11yLabel'), HIDDEN)).toBeTruthy();

    await r.unmount();
  });
});
