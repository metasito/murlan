// tests/native/ageSignal.test.tsx — only a store that says "under 13" takes an account away; no other answer changes anything.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import * as ReactNative from 'react-native';
import { act, renderHook, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const mockEligible = jest.fn<() => Promise<boolean | null>>();
const mockMandatory = jest.fn<() => Promise<boolean>>();
const mockAccess = jest.fn<() => Promise<string | null>>();
const mockRange = jest.fn<() => Promise<{ lowerBound: number | null; upperBound: number | null }>>();
let mockOnVision = false;
jest.mock('expo-age-range', () => ({
  isEligibleForAgeFeaturesAsync: () => mockEligible(),
  requestAgeSignalsAccessAsync: () => mockAccess(),
  requestAgeRangeAsync: () => mockRange(),
}));
jest.mock('@/modules/murlan-age-features', () => ({ __esModule: true, default: { mandatorySharingAsync: () => mockMandatory(), get onVision() { return mockOnVision; } } }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (on: () => void) => (require('react') as typeof React).useEffect(on, [on]),
}));

import AuthScreen from '@/app/auth';
import { followAgeSignal } from '@/lib/device/ageSignal';
import { AUTH_USER_KEY } from '@/lib/storageKeys';
import { translate } from '@/shared/i18n';
import { renderApp } from './harness/renderApp';
import { httpRequests, route } from './mocks/http';
import { netInfoListeners } from './mocks/netInfo';

const IOS = ReactNative.Platform.OS === 'ios';
const required = IOS ? mockEligible : mockMandatory;
const refusal = (code: string) => Object.assign(new Error(code), { code });
const CHILD = { lowerBound: null, upperBound: 12 };

/** The question's own module as a fresh start of the app has it. */
function start() {
  let signal!: typeof import('@/lib/device/ageSignal');
  jest.isolateModules(() => {
    jest.doMock('react', () => React);
    jest.doMock('react-native', () => ReactNative);
    signal = require('@/lib/device/ageSignal');
  });
  return signal;
}
const connectionChanges = () =>
  act(async () => {
    netInfoListeners().forEach((fn) => fn({ isConnected: true }));
  });

let stop = () => {};
beforeEach(() => {
  required.mockReset().mockResolvedValue(true);
  mockAccess.mockReset().mockResolvedValue(IOS ? null : 'SHARED');
  mockRange.mockReset().mockResolvedValue(CHILD);
  mockOnVision = false;
});
afterEach(() => stop());

describe('the store’s answer', () => {
  const says = async (): Promise<boolean> => {
    const signal = start();
    stop = signal.followAgeSignal();
    const { result } = await renderHook(() => signal.useUnder13());
    expect(result.current).toBe(false);
    await connectionChanges();
    return result.current;
  };

  it.each([
    ['12 and under', { lowerBound: null, upperBound: 12 }, true],
    ['0 to 12', { lowerBound: 0, upperBound: 12 }, true],
    // Apple's pages disagree on whether the bound is the last age inside the band or the gate above it; Google's is inclusive.
    ['up to 13', { lowerBound: null, upperBound: 13 }, IOS],
    ['13 to 15', { lowerBound: 13, upperBound: 15 }, false],
    ['a band the law draws across 13', { lowerBound: 12, upperBound: 15 }, false],
    ['an adult', { lowerBound: 18, upperBound: null }, false],
    ['nothing', { lowerBound: null, upperBound: null }, false],
  ])('%s', async (_, range, under) => {
    mockRange.mockResolvedValue(range);
    expect(await says()).toBe(under);
  });

  it.each([false, null])('is never asked for where the platform says %s to whether the law does', async (law) => {
    (required as typeof mockEligible).mockResolvedValue(law);
    expect(await says()).toBe(false);
    expect(mockAccess).not.toHaveBeenCalled();
    expect(mockRange).not.toHaveBeenCalled();
  });

  it('is not so much as asked about on Vision Pro, where asking crashes', async () => {
    mockOnVision = true;
    expect(await says()).toBe(false);
    expect(required).not.toHaveBeenCalled();
  });

  it.each(['NOT_SHARED', 'VERIFICATION_REQUIRED'])('is not read when Google Play answers %s', async (status) => {
    mockAccess.mockResolvedValue(status);
    expect(await says()).toBe(false);
    expect(mockRange).not.toHaveBeenCalled();
  });

  it('declined is not asked for again', async () => {
    mockRange.mockRejectedValue(refusal('ERR_AGE_RANGE_USER_DECLINED'));
    expect(await says()).toBe(false);
    await connectionChanges();
    expect(mockRange).toHaveBeenCalledTimes(1);
  });

  it('that never came is asked for again as the connection changes, and once it comes no more', async () => {
    required.mockRejectedValueOnce(refusal('-3'));
    const signal = start();
    stop = signal.followAgeSignal();
    const { result } = await renderHook(() => signal.useUnder13());
    await connectionChanges();
    expect(result.current).toBe(false);
    await connectionChanges();
    expect(result.current).toBe(true);
    await connectionChanges();
    expect(required).toHaveBeenCalledTimes(2);
  });
});

it('signs a player under 13 out, and says why where the form was', async () => {
  route('POST', '/api/auth/logout', { status: 500, body: 'no' });
  const view = await renderApp(<AuthScreen />, { user: { id: 'u1', username: 'Ana', tutorialSeenAt: null } });
  expect(screen.getByLabelText(translate('en', 'auth.usernameLabel'))).toBeTruthy();

  stop = followAgeSignal();
  await connectionChanges();

  await waitFor(() => expect(httpRequests().filter((r) => r.path === '/api/auth/logout')).toHaveLength(1));
  expect(screen.getByLabelText(new RegExp(translate('en', 'auth.under13Title')))).toBeTruthy();
  expect(screen.queryByLabelText(translate('en', 'auth.usernameLabel'))).toBeNull();
  expect(screen.getByRole('button', { name: translate('en', 'lobby.titleVsBot') })).toBeTruthy();
  await waitFor(async () => expect(await AsyncStorage.getItem(AUTH_USER_KEY)).toBeNull());
  await view.unmount();
});
