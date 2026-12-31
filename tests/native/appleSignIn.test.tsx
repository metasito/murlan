// tests/native/appleSignIn.test.tsx — Apple's button is there only where Apple is and never for a player under 13, and each
// answer of `POST /api/auth/apple` leads where it should: in, to the one thing still asked, or back to the button.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { Platform } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useSharedValue } from 'react-native-reanimated';

const mockAvailable = jest.fn<() => Promise<boolean>>();
const mockSignIn = jest.fn<(options: unknown) => Promise<{ identityToken: string; authorizationCode: string }>>();
jest.mock('expo-apple-authentication', () => ({
  isAvailableAsync: () => mockAvailable(),
  signInAsync: (options: unknown) => mockSignIn(options),
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
  AppleAuthenticationButtonType: { CONTINUE: 1 },
  AppleAuthenticationButtonStyle: { WHITE: 0 },
  AppleAuthenticationButton: (props: object) => {
    const { Pressable } = require('react-native') as typeof import('react-native');
    return (require('react') as typeof React).createElement(Pressable, { ...props, testID: 'apple' });
  },
}));
let mockUnder13 = false;
jest.mock('@/lib/device/ageSignal', () => ({ useUnder13: () => mockUnder13, followAgeSignal: () => () => {} }));
const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { replace: (...args: unknown[]) => mockReplace(...args), push: (...args: unknown[]) => mockPush(...args), back: jest.fn(), canGoBack: () => false },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (on: () => void) => (require('react') as typeof React).useEffect(on, [on]),
}));

import AuthScreen from '@/app/auth';
import { useStandsUnderPages } from '@/components/pageFlight';
import type { Bound, Flight } from '@/components/parts/camera';
import { en } from '@/locales/en';
import { renderApp } from './harness/renderApp';
import { httpRequests, route, type HttpReply } from './mocks/http';

const ANA = { id: 'u1', username: 'ana', tutorialSeenAt: null, email: 'ana@example.test', emailVerified: true, hasPassword: false };
const PROOF = { identityToken: 'token', authorizationCode: 'code' };
const refused = (status: number, code: string, field?: string): HttpReply => ({ status, body: { code, ...(field && { fields: { [field]: { code } } }) } });
const sent = () => httpRequests().filter(({ path }) => path === '/api/auth/apple').map(({ body }) => body);

/** The server's answers to the app, one after the other. */
function answers(...replies: HttpReply[]) {
  route('POST', '/api/auth/apple', () => replies.shift() ?? { status: 500, body: 'one too many' });
}
const press = (name: string) => act(async () => void fireEvent.press(screen.getByRole('button', { name })));
const pressApple = () => act(async () => void fireEvent.press(screen.getByTestId('apple')));

/** What the page is opened over: only over something does the camera take its time to leave. */
function Home() {
  const [clock, heading, to] = [useSharedValue(0), useSharedValue<1 | -1>(1), useSharedValue<Bound>('page')];
  const [flight] = React.useState<Flight>(() => ({ clock, heading, to }));
  useStandsUnderPages('offline', flight);
  return null;
}

async function onForm(under: React.ReactNode = null) {
  const view = await renderApp(<>{under}<AuthScreen /></>);
  await waitFor(() => expect(screen.getByTestId('apple')).toBeTruthy());
  return view;
}

beforeEach(() => {
  mockUnder13 = false;
  mockReplace.mockClear();
  mockPush.mockClear();
  mockAvailable.mockReset().mockResolvedValue(true);
  mockSignIn.mockReset().mockResolvedValue(PROOF);
});

describe('Apple’s button', () => {
  it('stands on both tabs', async () => {
    const view = await onForm();
    await act(async () => void fireEvent.press(screen.getByRole('tab', { name: en['auth.tabRegister'] })));
    expect(screen.getByLabelText(en['auth.emailLabel'])).toBeTruthy();
    expect(screen.getByTestId('apple')).toBeTruthy();
    await view.unmount();
  });

  it('is not there where Apple is not', async () => {
    // Android answers for itself, through the package as it is shipped.
    const { isAvailableAsync } = jest.requireActual<typeof import('expo-apple-authentication')>('expo-apple-authentication');
    mockAvailable.mockImplementation(Platform.OS === 'android' ? isAvailableAsync : async () => false);
    const view = await renderApp(<AuthScreen />);
    expect(screen.getByLabelText(en['auth.usernameLabel'])).toBeTruthy();
    expect(screen.queryByTestId('apple')).toBeNull();
    await view.unmount();
  });

  it('is never shown to a player under 13', async () => {
    mockUnder13 = true;
    const view = await renderApp(<AuthScreen />);
    expect(mockAvailable).toHaveBeenCalled();
    expect(screen.queryByTestId('apple')).toBeNull();
    await view.unmount();
  });
});

it('waits in its own place while Apple answers, and takes no second press, nor the gold key one', async () => {
  let answer: (proof: typeof PROOF) => void = () => {};
  mockSignIn.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  answers({ status: 200, body: ANA });
  const view = await onForm();
  await pressApple();
  // A reader who pressed it is still on it, and hears what it does.
  expect(screen.getByTestId('apple')).toBeTruthy();
  expect(await screen.findByText(en['auth.appleWaiting'])).toBeTruthy();
  await pressApple();
  const password = screen.getByLabelText(en['auth.passwordLabel']);
  await act(async () => void fireEvent.changeText(screen.getByLabelText(en['auth.usernameLabel']), 'ana'));
  await act(async () => void fireEvent.changeText(password, 'e2e-test-pw'));
  await act(async () => void fireEvent(password, 'submitEditing'));
  expect(httpRequests().map(({ path }) => path)).not.toContain('/api/auth/login');
  expect(screen.getByRole('button', { name: en['auth.submitLogin'] })).toBeDisabled();
  await act(async () => answer(PROOF));
  await waitFor(() => expect(mockReplace).toHaveBeenCalled());
  expect(mockSignIn).toHaveBeenCalledTimes(1);
  await view.unmount();
});

it('takes no press while the gold key waits', async () => {
  route('POST', '/api/auth/login', () => new Promise<HttpReply>(() => {}));
  const view = await onForm();
  await act(async () => void fireEvent.changeText(screen.getByLabelText(en['auth.usernameLabel']), 'ana'));
  await act(async () => void fireEvent.changeText(screen.getByLabelText(en['auth.passwordLabel']), 'e2e-test-pw'));
  await press(en['auth.submitLogin']);
  await act(async () => void fireEvent.press(screen.getByTestId('apple', { includeHiddenElements: true })));
  expect(mockSignIn).not.toHaveBeenCalled();
  await view.unmount();
});

it('signs a known player in, asking Apple for the address and nothing else', async () => {
  answers({ body: ANA });
  const view = await onForm();
  await pressApple();
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/'));
  expect(mockSignIn).toHaveBeenCalledWith({ requestedScopes: [1] });
  expect(sent()).toEqual([{ ...PROOF }]);
  await view.unmount();
});

it('says nothing when the player closes Apple’s sheet, and says so when Apple fails', async () => {
  mockSignIn.mockRejectedValueOnce(Object.assign(new Error('closed'), { code: 'ERR_REQUEST_CANCELED' }));
  const view = await onForm();
  await pressApple();
  expect(screen.queryByTestId('form-error')).toBeNull();

  mockSignIn.mockRejectedValueOnce(Object.assign(new Error('broke'), { code: 'ERR_REQUEST_UNKNOWN' }));
  await pressApple();
  expect(screen.getByTestId('form-error')).toHaveTextContent(en['auth.appleFailed']);
  expect(sent()).toEqual([]);
  await view.unmount();
});

it('is on an iPhone’s form from the first frame', async () => {
  if (Platform.OS !== 'ios') return;
  mockAvailable.mockReturnValue(new Promise(() => {}));
  const view = await renderApp(<AuthScreen />);
  expect(screen.getByTestId('apple')).toBeTruthy();
  await view.unmount();
});

it('goes back from a step to signing in by the page’s own way back, and an answer still on its way signs nobody in', async () => {
  let answer: (reply: HttpReply) => void = () => {};
  const replies: (HttpReply | Promise<HttpReply>)[] = [refused(409, 'APPLE_USERNAME_REQUIRED'), new Promise((resolve) => (answer = resolve))];
  route('POST', '/api/auth/apple', () => replies.shift()!);
  const view = await onForm();
  await pressApple();
  await act(async () => void fireEvent.changeText(await screen.findByLabelText(en['auth.usernameLabel']), 'ana'));
  await press(en['auth.submitRegister']);
  expect(sent()).toHaveLength(2);
  await press(en['common.back']);
  expect(screen.getByLabelText(en['auth.passwordLabel'])).toBeTruthy();
  await act(async () => answer({ body: ANA }));
  expect(mockReplace).not.toHaveBeenCalled();
  expect(screen.getByTestId('apple')).toBeTruthy();
  await view.unmount();
});

describe('a new player', () => {
  it('chooses a name with the same proof, and a taken one is refused in its field', async () => {
    answers(refused(409, 'APPLE_USERNAME_REQUIRED'), refused(409, 'USERNAME_TAKEN', 'username'), { body: ANA });
    const view = await onForm();
    await pressApple();
    const name = await screen.findByLabelText(en['auth.usernameLabel']);
    expect(screen.queryByLabelText(en['auth.passwordLabel'])).toBeNull();
    expect(screen.getByTestId('consent')).toBeTruthy();

    await press(en['auth.submitRegister']);
    expect(screen.getAllByText(en['auth.missingUsername'], { includeHiddenElements: true }).length).toBeGreaterThan(0);
    expect(sent()).toHaveLength(1);

    await act(async () => void fireEvent.changeText(name, ' ana '));
    await press(en['auth.submitRegister']);
    await waitFor(() => expect(screen.getAllByText(en['server.USERNAME_TAKEN'], { includeHiddenElements: true }).length).toBeGreaterThan(0));
    expect(screen.queryByTestId('form-error')).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();

    await press(en['auth.submitRegister']);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/'));
    expect(sent()[2]).toEqual({ ...PROOF, username: 'ana' });
    await view.unmount();
  });

  it('can go back to signing in', async () => {
    answers(refused(409, 'APPLE_USERNAME_REQUIRED'));
    const view = await onForm();
    await pressApple();
    await press(en['auth.checkEmailBackToSignIn']);
    expect(screen.getByLabelText(en['auth.passwordLabel'])).toBeTruthy();
    expect(screen.getByTestId('apple')).toBeTruthy();
    await view.unmount();
  });
});

it('links an account by its password, a wrong one refused in its field and a forgotten one recovered', async () => {
  answers(refused(409, 'APPLE_LINK_REQUIRED'), refused(401, 'INVALID_CREDENTIALS', 'password'), { body: ANA });
  const view = await onForm();
  await pressApple();
  const password = await screen.findByLabelText(en['auth.passwordLabel']);
  expect(screen.queryByLabelText(en['auth.usernameLabel'])).toBeNull();
  await press(en['auth.forgotPassword']);
  expect(mockPush).toHaveBeenCalledWith('/recover');

  await act(async () => void fireEvent.changeText(password, 'river-lantern'));
  await press(en['auth.submitLogin']);
  await waitFor(() => expect(screen.getAllByText(en['server.INVALID_CREDENTIALS'], { includeHiddenElements: true }).length).toBeGreaterThan(0));
  expect(screen.queryByTestId('form-error')).toBeNull();

  await press(en['auth.submitLogin']);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/'));
  expect(sent()[2]).toEqual({ ...PROOF, password: 'river-lantern' });
  await view.unmount();
});

it.each([
  ['a name', 'APPLE_USERNAME_REQUIRED', en['auth.usernameLabel'], en['auth.submitRegister']],
  ['a password', 'APPLE_LINK_REQUIRED', en['auth.passwordLabel'], en['auth.submitLogin']],
])('leaves for where the player came from once %s is given, and never shows the form again', async (_, code, label, key) => {
  answers(refused(409, code), { body: ANA });
  const view = await onForm(<Home />);
  await pressApple();
  await act(async () => void fireEvent.changeText(await screen.findByLabelText(label), 'river-lantern'));
  await press(key);
  expect(screen.queryByTestId('apple')).toBeNull();
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/'));
  await view.unmount();
});

it('goes back to the button, and says why, once the proof is too old', async () => {
  answers(refused(409, 'APPLE_USERNAME_REQUIRED'), refused(401, 'APPLE_TOKEN_INVALID'));
  const view = await onForm();
  await pressApple();
  await act(async () => void fireEvent.changeText(await screen.findByLabelText(en['auth.usernameLabel']), 'ana'));
  await press(en['auth.submitRegister']);
  await waitFor(() => expect(screen.getByTestId('apple')).toBeTruthy());
  expect(screen.getByTestId('form-error')).toHaveTextContent(en['auth.appleExpired']);
  expect(mockReplace).not.toHaveBeenCalled();
  await view.unmount();
});
