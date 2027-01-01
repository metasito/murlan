// tests/native/profileForm.test.tsx — the trend panels on the profile.
//
// The case that ships broken is the small one. A player three matches in must
// get something honest rather than an empty chart with axes, and a player with
// no matches at all must not be shown a panel about matches.
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';

let mockAsked: { view?: string } = {};
const mockPush = jest.fn<(...to: unknown[]) => void>();
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: (...to: unknown[]) => mockPush(...to), replace: jest.fn() },
  useLocalSearchParams: () => mockAsked,
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
}));

import React from 'react';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { translate, DEFAULT_LOCALE } from '@/shared/i18n';
import type { TranslationKey, TranslationParams } from '@/shared/i18n';
import * as i18n from '@/lib/i18n';
import { signOf } from '@/components/profile/goalSigns';
import { ACHIEVEMENTS } from '@/lib/achievements';
import { StyleSheet } from 'react-native';

import { PASSWORD_MIN } from '@/shared/passwordLength';

import type { AuthUser } from '@/context/AuthContext';
import { bannerLog } from './harness/bannerLog';
import { setWindow } from './harness/env';
import { queriesSettled, renderApp } from './harness/renderApp';
import { httpRequests, route } from './mocks/http';

const { shown, BannerLog } = bannerLog();
let user: AuthUser = { id: 'u1', username: 'Ana' };

const ProfileScreen = require('@/app/profile').default as React.ComponentType;
const SettingsPage = require('@/app/settings').default as React.ComponentType;
/** The profile, and the settings over it once they are asked for. */
function Screens() {
  const [settings, setSettings] = React.useState(false);
  React.useEffect(() => {
    mockPush.mockImplementation((to) => {
      const { pathname, params } = to as { pathname?: string; params?: typeof mockAsked };
      if (pathname !== '/settings') return;
      mockAsked = params ?? {};
      setSettings(true);
    });
  }, []);
  return <><ProfileScreen />{settings && <SettingsPage />}</>;
}

const t = (key: string, params?: TranslationParams) =>
  translate(DEFAULT_LOCALE, key as TranslationKey, params);


const match = (id: string, daysAgo: number, placement: number, playerCount = 4, gameMode = 'free_for_all') => ({
  id,
  userId: 'u1',
  finishedAt: new Date(Date.UTC(2026, 7, 20 - daysAgo)).toISOString(),
  gameMode,
  placement,
  playerCount,
  points: 3,
  opponents: [],
  participants: [],
  replayId: null,
});

type View = Awaited<ReturnType<typeof renderApp>>;
/** The account is looked after in the settings, which the profile leads to. */
const openAccount = async (view: View, door: 'profile.accountDoor' | 'profile.addEmailTitle' = 'profile.accountDoor') => {
  if (door === 'profile.accountDoor') await fireEvent.press(view.getByTestId('btn-rename'));
  await fireEvent.press(view.getByLabelText(door === 'profile.addEmailTitle' ? `${t(door)}. ${t('profile.emailNote')}` : t(door)));
};

const refusedFields = (view: View) => view.queryAllByTestId('field-refused', { includeHiddenElements: true });

async function show(history: unknown[], roundsPlayed = history.length) {
  const answer = (path: string, body: unknown) => route('GET', path, { body });
  answer('/api/stats/history', history);
  answer('/api/stats/me', {
    userId: 'u1',
    roundsPlayed,
    roundsWon: 1,
    matchesWon: 1,
    currentStreak: 1,
    bestStreak: 2,
    dailyStreak: 1,
    bombsPlayed: 0,
  });
  answer('/api/ratings/me', { season: '2026-08', rating: 1000, rounds: history.length, provisional: true });
  answer('/api/stats/achievements', []);
  answer('/api/replays', []);
  await setWindow({ width: 800, height: 600 });
  const view = await renderApp(
    <>
      <BannerLog />
      <Screens />
    </>,
    { user }
  );
  await queriesSettled();
  return view;
}

beforeEach(() => {
  user = { id: 'u1', username: 'Ana' };
  mockAsked = {};
  route('POST', '/api/auth/change-password', { body: { ok: true } });
  route('POST', '/api/auth/resend-verification', { body: { ok: true } });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the profile trend panels', () => {
  it('say something honest on three matches, not an empty chart', async () => {
    const view = await show([match('a', 1, 1), match('b', 2, 3), match('c', 3, 2)]);
    // The sample is named rather than implied — three matches is three, not "recent".
    expect(view.getByText(t('profile.formSampleNote_other', { count: 3 }), { includeHiddenElements: true })).toBeTruthy();
    await fireEvent.press(view.getByTestId('profile-known'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/profile', params: { view: 'numbers' } });
    await view.unmount();
    mockAsked = { view: 'numbers' };
    const numbers = await show([match('a', 1, 1), match('b', 2, 3), match('c', 3, 2)]);
    expect(numbers.getByText(t('profile.formDistributionLabel'))).toBeTruthy();
    await numbers.unmount();
  });

  // The floor: everything above would pass just as well if the panel rendered
  // unconditionally, which is exactly the empty-chart-with-axes this must avoid.
  it('are absent entirely for a player with no matches', async () => {
    const view = await show([]);
    expect(view.getByText(t('profile.statsEmptyTitle'), { includeHiddenElements: true })).toBeTruthy();
    expect(view.queryByTestId('profile-known')).toBeNull();
    await view.unmount();
    mockAsked = { view: 'numbers' };
    const numbers = await show([]);
    expect(numbers.queryByText(t('profile.formDistributionLabel'))).toBeNull();
    await numbers.unmount();
  });

  it('split by table size, so one strong seat count is visible', async () => {
    mockAsked = { view: 'numbers' };
    const view = await show([
      match('a', 1, 1, 3),
      match('b', 2, 2, 3),
      match('c', 3, 4, 4),
    ]);

    expect(view.getByText(t('profile.formByPlayersLabel'))).toBeTruthy();
    expect(view.getByLabelText(t('profile.formPlacementRowA11yLabel_other', {
      position: t('result.position1'),
      n: 1,
      count: 3,
    }))).toBeTruthy();
    expect(view.queryByText(t('profile.formSpan_other', { count: 3 }))).toBeNull();
    await view.unmount();
  });

  it('give every table its row, the average in the language\'s own form, and name how far back they go', async () => {
    mockAsked = { view: 'numbers' };
    await act(() => i18n.setLocale('it'));
    const view = await show([match('a', 1, 1), match('b', 2, 4), match('c', 3, 3, 4, 'teams')], 128);
    const said = (table: number | string) => within(view.getByTestId(`form-table-${table}`)).getAllByText(/./, { includeHiddenElements: true }).map((text) => text.props.children);
    expect([2, 3, 4, 'teams'].map(said)).toEqual([[2, '–'], [3, '–'], [4, '2,5'], ['2 vs 2', '3,0']]);
    expect(view.getAllByText(translate('it', 'profile.formAveragePlacement'), { includeHiddenElements: true })).toHaveLength(1);
    expect(view.getByText(translate('it', 'profile.formSpan_other', { count: 3 }))).toBeTruthy();
    await act(() => i18n.setLocale(DEFAULT_LOCALE));
    await view.unmount();
  });
});

it('asks for the goals only once their tab is opened', async () => {
  const asked = () => httpRequests().filter((r) => r.path === '/api/stats/achievements').length;
  const view = await show([match('a', 1, 1)]);
  expect(asked()).toBe(0);
  await fireEvent.press(view.getByRole('tab', { name: t('profile.achievementsTitle') }));
  await queriesSettled();
  expect(asked()).toBe(1);
});

describe('a medal', () => {
  it('has its sign cut into it in its first frame, whichever goal it is for, and one of its own for each there is', async () => {
    const signs = [...ACHIEVEMENTS.map(({ id }) => id), 'a_goal_of_tomorrow'].map((id) => JSON.stringify(signOf(id, 'ink', 'ground')));
    expect(signs).toHaveLength(ACHIEVEMENTS.length + 1);
    expect(new Set(signs).size).toBe(signs.length);
    expect(signs).not.toContain('null');
  });
});

describe('the account controls', () => {
  it('leads from the settings it opens to how the game is played', async () => {
    const view = await show([match('m1', 0, 1)]);
    await openAccount(view);
    await fireEvent.press(view.getByRole('tab', { name: t('settings.viewHelp') }));
    await fireEvent.press(view.getByTestId('home-how-to-play'));
    expect(mockPush).toHaveBeenLastCalledWith('/rules', { inTransition: true });
    await view.unmount();
  });

  it('confirm a changed password, and that other sessions were signed out', async () => {
    shown.length = 0;
    const view = await show([]);
    await openAccount(view);
    await fireEvent.press(view.getByLabelText(t('profile.changePasswordAction')));
    await fireEvent.changeText(view.getByTestId('input-current-password'), 'old-secret');
    await fireEvent.changeText(view.getByTestId('input-new-password'), 'new-secret');
    const saves = view.getAllByLabelText(t('common.save'));
    await fireEvent.press(saves[saves.length - 1]);

    await waitFor(() =>
      expect(shown).toContainEqual(expect.objectContaining({ message: t('profile.passwordChangedBody') }))
    );
    await view.unmount();
  });

  it('offer no change of password to an account that has none', async () => {
    user = { id: 'u1', username: 'Ana', hasPassword: false };
    const view = await show([]);
    await openAccount(view);
    expect(view.getByLabelText(t('settings.exportData'))).toBeTruthy();
    expect(view.queryByLabelText(t('profile.changePasswordAction'))).toBeNull();
    await view.unmount();
  });

  it('state the new password rule, and put a refusal of it in its place', async () => {
    const refusal = { code: 'PASSWORD_TOO_SHORT', message: '', params: { min: PASSWORD_MIN } };
    route('POST', '/api/auth/change-password', { status: 400, body: { ...refusal, fields: { newPassword: refusal } } });
    const rule = t('auth.passwordRuleShort', { min: PASSWORD_MIN });
    const view = await show([]);
    await openAccount(view);
    await fireEvent.press(view.getByLabelText(t('profile.changePasswordAction')));
    expect(view.getByText(rule)).toBeTruthy();
    await fireEvent.changeText(view.getByTestId('input-current-password'), 'old-secret');
    await fireEvent.changeText(view.getByTestId('input-new-password'), 'abc');
    const saves = view.getAllByLabelText(t('common.save'));
    await fireEvent.press(saves[saves.length - 1]);

    await waitFor(() =>
      expect(view.getByTestId('change-password-field-error').props.children).toBe(
        t('server.PASSWORD_TOO_SHORT', { min: PASSWORD_MIN })
      )
    );
    expect(view.queryByText(rule)).toBeNull();
    expect(view.queryByTestId('change-password-error')).toBeNull();
    await view.unmount();
  });

  it('say a wrong current password beside the field it was typed in', async () => {
    const refusal = { code: 'WRONG_CURRENT_PASSWORD', message: '', params: {} };
    route('POST', '/api/auth/change-password', { status: 401, body: { ...refusal, fields: { currentPassword: refusal } } });
    const view = await show([]);
    await openAccount(view);
    await fireEvent.press(view.getByLabelText(t('profile.changePasswordAction')));
    await fireEvent.changeText(view.getByTestId('input-current-password'), 'not-it');
    await fireEvent.changeText(view.getByTestId('input-new-password'), 'new-secret');
    const saves = view.getAllByLabelText(t('common.save'));
    await fireEvent.press(saves[saves.length - 1]);

    await waitFor(() =>
      expect(view.getByTestId('current-password-error').props.children).toBe(t('server.WRONG_CURRENT_PASSWORD'))
    );
    expect(view.queryByTestId('change-password-error')).toBeNull();
    // The form's own way: the edge of the refused field alone is red.
    expect(refusedFields(view)).toHaveLength(1);
    await view.unmount();
  });

  it('put a refused e-mail address under its field, whose edge is red', async () => {
    const refusal = { code: 'EMAIL_INVALID', message: '', params: {} };
    route('POST', '/api/auth/add-email', { status: 400, body: { ...refusal, fields: { email: refusal } } });
    user = { id: 'u1', username: 'Ana', email: null };
    const view = await show([]);
    await openAccount(view, 'profile.addEmailTitle');
    await fireEvent.press(within(view.getByTestId('settings-scroll')).getByRole('button', { name: t('profile.addEmailTitle') }));
    await fireEvent.changeText(view.getByTestId('input-add-email'), 'ana@example.test');
    const saves = view.getAllByLabelText(t('common.save'));
    await fireEvent.press(saves[saves.length - 1]);
    await waitFor(() => expect(view.getByTestId('add-email-error')).toHaveTextContent(t('server.EMAIL_INVALID')));
    expect(refusedFields(view)).toHaveLength(1);
    await view.unmount();
  });

  it('say that the account is gone and lead to the sign-in once it is deleted', async () => {
    route('DELETE', '/api/users/me', { body: {} });
    const view = await show([]);
    await openAccount(view);
    await fireEvent.press(view.getByLabelText(t('settings.deleteAccount')));
    await act(async () => {
      fireEvent.press(view.getByTestId('confirm-accept', { includeHiddenElements: true }));
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/auth', { inTransition: true }));
    expect(shown.map(({ title }) => title)).toContain(t('settings.deletedTitle'));
    await view.unmount();
  });

  it('announce a refused rename as a live region, in the words of that refusal', async () => {
    route('PATCH', '/api/users/me', { status: 409, body: { code: 'USERNAME_TAKEN', message: '' } });
    const view = await show([]);
    await fireEvent.press(view.getByTestId('btn-rename'));
    await fireEvent.changeText(view.getByTestId('input-rename'), 'Besi');
    await fireEvent.press(view.getByLabelText(t('common.save')));

    const error = await view.findByTestId('field-error');
    expect(error.props.accessibilityLiveRegion).toBe('polite');
    expect(error).toHaveTextContent(t('server.USERNAME_TAKEN'));
    await view.unmount();
  });

  it('resend the verification mail in the active locale', async () => {
    user = { id: 'u1', username: 'Ana', email: 'ana@example.test', emailVerified: false };
    jest.spyOn(i18n, 'getLocale').mockReturnValue('it');
    const view = await show([]);
    await openAccount(view);
    await fireEvent.press(within(view.getByTestId('settings-scroll')).getByRole('button', { name: t('profile.verifyEmailTitle') }));
    await act(async () => {
      fireEvent.press(view.getByLabelText(t('profile.verifyEmailResend')));
    });

    expect(httpRequests().filter((r) => r.path === '/api/auth/resend-verification').map((r) => [r.method, r.body])).toEqual([
      ['POST', { locale: 'it' }],
    ]);
    await view.unmount();
  });
});

describe('a new player with an address to verify', () => {
  it('is told why, and taken from the profile straight to where the code is typed', async () => {
    user = { id: 'u1', username: 'Ana', email: 'ana@example.test', emailVerified: false };
    const view = await show([], 0);
    await fireEvent.press(view.getByLabelText(`${t('profile.verifyEmailTitle')}. ${t('profile.emailNote')}`));
    expect(mockPush).toHaveBeenLastCalledWith('/verify-email', { inTransition: true });
    await view.unmount();
  });

  it('has the figure beside the words where the strips over them have taken the height', async () => {
    user = { id: 'u1', username: 'Ana', email: 'ana@example.test', emailVerified: false };
    const view = await show([], 0);
    await setWindow({ width: 1280, height: 720 });
    expect(StyleSheet.flatten(view.getByText(t('profile.statsEmptyTitle'), { includeHiddenElements: true }).props.style).textAlign).toBe('left');
    await view.unmount();
  });
});
