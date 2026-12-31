// tests/native/authNextDestination.test.tsx — signing in from "Play online"
// must return to that flow. `destinationAfterAuth` decides where, and is unit
// tested; what needs rendering is that the screen reads the param at all and
// hands the answer to the router instead of the hardcoded "/".
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};

// Wrapped rather than passed by reference: `import AuthScreen` hoists above
// `const mockReplace`, so a factory that reads the binding eagerly captures
// `undefined` and every replace throws into the screen's own catch.
const mockBack = jest.fn();
/** Whether the sign-in lies over the screen it was asked for from. */
let mockOver = true;
jest.mock('expo-router', () => ({
  router: {
    replace: (...args: unknown[]) => mockReplace(...args),
    push: jest.fn(),
    back: () => mockBack(),
    canGoBack: () => mockOver,
  },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (on: () => void) => (require('react') as typeof React).useEffect(on, [on]),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import AuthScreen from '@/app/auth';
import { useAuth } from '@/context/AuthContext';
import { returnPathFor } from '@/lib/authRedirect';
import { HAD_ACCOUNT_KEY } from '@/lib/storageKeys';
import { en as locale } from '@/locales/en';
import { renderApp } from './harness/renderApp';
import { route } from './mocks/http';

const mount = () => {
  route('POST', '/api/auth/login', { body: { id: 'u1', username: 'ana' } });
  return renderApp(<AuthScreen />);
};

async function signIn() {
  await fireEvent.changeText(screen.getByLabelText(locale['auth.usernameLabel']), 'ana');
  await fireEvent.changeText(screen.getByLabelText(locale['auth.passwordLabel']), 'secret1');
  await fireEvent.press(screen.getByRole('button', { name: locale['auth.submitLogin'] }));
}

describe('where signing in lands', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    mockBack.mockClear();
    mockOver = true;
    mockParams = {};
  });

  it('returns to the flow that sent the player here', async () => {
    mockParams = { next: '/(online)/quickmatch' };
    const view = await mount();

    await signIn();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(online)/quickmatch'));

    await view.unmount();
  });

  it('returns a deep link into the online group to the screen it named, params and all', async () => {
    for (const [segments, params, landing] of [
      [['(online)', 'replay'], { id: 'g 7' }, '/(online)/replay?id=g%207'],
      [['(online)', 'history'], {}, '/(online)/history'],
      [['(online)', 'friends'], {}, '/(online)/friends'],
      [['(online)', 'leaderboard'], {}, '/(online)/leaderboard'],
    ] as const) {
      mockReplace.mockClear();
      mockParams = { next: returnPathFor(segments, params) };
      const view = await mount();

      await signIn();
      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(landing));

      await view.unmount();
    }
  });

  it('goes back to where the player stood when nothing waits behind it, and home when it was opened by its address', async () => {
    const view = await mount();
    await signIn();
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
    expect(mockReplace).not.toHaveBeenCalled();
    await view.unmount();

    mockOver = false;
    const alone = await mount();
    await signIn();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/'));
    await alone.unmount();
  });

  it('refuses a destination outside the app', async () => {
    mockParams = { next: 'https://evil.example.com' };
    mockOver = false;
    const view = await mount();

    await signIn();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/'));

    await view.unmount();
  });

  it('takes a player signed in already straight there', async () => {
    mockParams = { next: '/join/QX7K2M' };
    const view = await renderApp(<AuthScreen />, { user: { id: 'u1', username: 'ana' } });
    expect(mockReplace.mock.calls).toEqual([['/join/QX7K2M']]);
    await view.unmount();
  });
});

describe('which view the page opens on', () => {
  it.each([
    ['a sign-up where something waits and nobody ever signed in', false, { next: '/join/QX7K2M' }, 'auth.tabRegister'],
    ['a sign-in where nothing waits', false, {}, 'auth.tabLogin'],
    ['a sign-in where somebody has signed in before', true, { next: '/join/QX7K2M' }, 'auth.tabLogin'],
  ] as const)('%s', async (_what, before, params, tab) => {
    await (before ? AsyncStorage.setItem(HAD_ACCOUNT_KEY, '1') : AsyncStorage.removeItem(HAD_ACCOUNT_KEY));
    mockParams = params;
    // As every way there has it: the page is made once the device has said who was here.
    const Late = () => (useAuth().loading ? null : <AuthScreen />);
    const view = await renderApp(<Late />);
    expect(screen.getByRole('tab', { name: locale[tab] }).props.accessibilityState.selected).toBe(true);
    await view.unmount();
  });

  it('says that the session ended where that is what led here', async () => {
    mockParams = { notice: 'sessionEnded', next: '/(online)/friends' };
    const view = await mount();
    expect(screen.getByText(locale['auth.sessionEndedNotice'])).toBeTruthy();
    await view.unmount();
  });
});
