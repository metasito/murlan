// tests/native/registerCheckEmail.test.tsx — #897: registration answers
// neutrally, with no user object in the body, so the client learns whether it
// actually signed in from GET /api/auth/me. A person who registers must be asked
// for the code, or shown a "check your email" state where no session came, never a silent no-op (a bare navigate
// to "/", as if nothing had happened), never a spurious error when the
// follow-up confirms no session, and never a silent "not signed in" when the
// follow-up itself cannot be reached at all (a dropped connection right
// after a successful registration).
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { replace: (...args: unknown[]) => mockReplace(...args), push: (...args: unknown[]) => mockPush(...args), back: jest.fn(), canGoBack: () => false },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (on: () => void) => (require('react') as typeof React).useEffect(on, [on]),
}));

import AuthScreen from '@/app/auth';
import { en as locale } from '@/locales/en';
import { renderApp } from './harness/renderApp';
import { route, unreachable, type HttpReply } from './mocks/http';

const SIGNED_IN = {
  id: 'u1',
  username: 'newplayer',
  tutorialSeenAt: null,
  email: 'newplayer@example.test',
  emailVerified: false,
};

/** What every `GET /api/auth/me` answers, at boot and after registering alike. */
let me: HttpReply | typeof unreachable;

const mount = () => renderApp(<AuthScreen />, { me });

async function fillAndSubmitRegister() {
  await act(async () => {
    fireEvent.press(screen.getByRole('tab', { name: locale['auth.tabRegister'] }));
  });
  await act(async () => {
    fireEvent.changeText(screen.getByLabelText(locale['auth.usernameLabel']), 'newplayer');
  });
  await act(async () => {
    fireEvent.changeText(screen.getByLabelText(locale['auth.emailLabel']), 'newplayer@example.test');
  });
  await act(async () => {
    fireEvent.changeText(screen.getByLabelText(locale['auth.passwordLabel']), 'river-lantern-42');
  });
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: locale['auth.submitRegister'] }));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  route('POST', '/api/auth/register', { status: 202, body: {} });
});

describe('registering signs this device in', () => {
  beforeEach(() => {
    me = { status: 401 };
  });

  it('goes on to the code in place of the sign-up, with what waited behind it, and nowhere else', async () => {
    const view = await mount();
    route('GET', '/api/auth/me', { body: SIGNED_IN });
    await fillAndSubmitRegister();

    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mockReplace.mock.calls).toEqual([[{ pathname: '/verify-email', params: { next: '/' } }]]);
    expect(mockPush).not.toHaveBeenCalled();
    view.unmount();
  });
});

describe('registering to an address this device did not end up signed in with', () => {
  // The response is the same neutral 202 either way; here GET /api/auth/me
  // confirms — with a definitive 401 — that no session was minted for this
  // device.
  beforeEach(() => {
    me = { status: 401 };
  });

  it('still shows the check-your-email state — not a spurious error', async () => {
    const view = await mount();
    await fillAndSubmitRegister();

    await waitFor(() => expect(screen.getByText(locale['auth.checkEmailTitle'], { includeHiddenElements: true })).toBeTruthy());
    expect(screen.queryByText(locale['auth.serverSilent'])).toBeNull();
    const code = { pathname: '/verify-email', params: { email: 'newplayer@example.test' } };
    expect(mockPush.mock.calls).toEqual([[code]]);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: locale['auth.checkEmailVerifyNow'] }));
    });
    expect(mockPush.mock.calls).toEqual([[code], [code]]);
    view.unmount();
  });

  it('offers a way back to signing in rather than a dead end', async () => {
    const view = await mount();
    await fillAndSubmitRegister();
    await waitFor(() => expect(screen.getByText(locale['auth.checkEmailTitle'], { includeHiddenElements: true })).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: locale['auth.checkEmailBackToSignIn'] }));
    });

    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByLabelText(locale['auth.usernameLabel'])).toBeTruthy();
    expect(
      screen.getByRole('tab', { name: locale['auth.tabLogin'] }).props.accessibilityState.selected
    ).toBe(true);
    view.unmount();
  });
});

describe('a network hiccup right after registering', () => {
  // The POST already succeeded — this only breaks the follow-up
  // GET /api/auth/me, so fetchMe() resolves `undefined` (unanswered), not
  // `null` (confirmed signed out). Treating the two the same is the defect:
  // it would show "check your email" with signedIn: false, telling an
  // already-registered player to go sign back in.
  beforeEach(() => {
    me = unreachable;
  });

  it('surfaces an error instead of a confident "not signed in" state', async () => {
    const view = await mount();
    await fillAndSubmitRegister();

    await waitFor(() => expect(screen.getByText(locale['auth.serverSilent'])).toBeTruthy());
    expect(screen.queryByText(locale['auth.checkEmailTitle'], { includeHiddenElements: true })).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
    await view.unmount();
  });
});
