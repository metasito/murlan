// What the server refuses about a field is said in that field, once, and only until it is edited; its rule stands there
// before anything is sent, and says when it is kept. In the strip a keyboard leaves,
// the rule of the field in use is over them, or one field is seen at a time where they do not fit side by side.
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import React from 'react';
import { Dimensions, Keyboard, StyleSheet } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (on: () => void) => (require('react') as typeof React).useEffect(on, [on]),
}));

import AuthScreen from '@/app/auth';
import RecoverScreen from '@/app/recover';
import { translate, type TranslationKey, type TranslationParams } from '@/shared/i18n';
import { PASSWORD_MIN } from '@/shared/passwordLength';
import { USERNAME_MAX, USERNAME_MIN } from '@/shared/username';
import { setWindow } from './harness/env';
import { renderApp } from './harness/renderApp';
import { route, unreachable } from './mocks/http';

const en = (key: TranslationKey, params?: TranslationParams) => translate('en', key, params);
const app = (ui: React.ReactElement) => renderApp(ui, { me: { status: 401 }, cached: null });
const press = (role: 'button' | 'tab', name: string) =>
  act(async () => {
    fireEvent.press(screen.getByRole(role, { name }));
  });
const type = (label: string, text: string) =>
  act(async () => {
    fireEvent.changeText(screen.getByLabelText(label), text);
  });

const refused = (fields: Record<string, { code: string; params: object }>) => ({
  status: 400,
  body: { ...Object.values(fields)[0], fields },
});

/** The keyboard, brought up and put away by hand. */
function hearsKeyboard() {
  const heard: Record<string, (e: { endCoordinates: { height: number; screenY: number } }) => void> = {};
  const listens = jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, on: (typeof heard)[string]) => {
    heard[name] = on;
    return { remove: () => {} };
  }) as unknown as typeof Keyboard.addListener);
  const keyboard = (does: 'Show' | 'Hide', height: number) => act(async () => Object.entries(heard).forEach(([name, on]) => name.endsWith(does) && on({ endCoordinates: { height, screenY: Dimensions.get('window').height - height } })));
  return { keyboard, listens };
}

async function register() {
  await press('tab', en('auth.tabRegister'));
  await type(en('auth.usernameLabel'), 'a!');
  await type(en('auth.emailLabel'), 'nope');
  await type(en('auth.passwordLabel'), 'abc');
  await press('button', en('auth.submitRegister'));
}

const shownErrors = () => screen.queryAllByTestId('field-error').map((node) => node.props.children);

describe('a refused form', () => {
  beforeEach(() => {
    route('POST', '/api/auth/register', refused({
      username: { code: 'USERNAME_TOO_SHORT', params: { min: USERNAME_MIN } },
      email: { code: 'EMAIL_INVALID', params: {} },
      password: { code: 'PASSWORD_TOO_SHORT', params: { min: PASSWORD_MIN } },
    }));
  });

  it('states each field\'s rule before anything is sent, only when signing up, and says when it is kept', async () => {
    const view = await app(<AuthScreen />);
    const rules = [en('auth.usernameRuleShort', { min: USERNAME_MIN, max: USERNAME_MAX }), en('auth.passwordRuleShort', { min: PASSWORD_MIN })];
    const fields = [en('auth.usernameLabel'), en('auth.passwordLabel')];
    const kept = () => screen.queryAllByTestId('rule-kept', { includeHiddenElements: true }).length;
    const shown = (rule: string) => screen.queryByText(rule, { includeHiddenElements: true });
    for (const field of fields) await fireEvent(screen.getByLabelText(field), 'focus');
    for (const rule of rules) expect(shown(rule)).toBeNull();
    await press('tab', en('auth.tabRegister'));
    for (const [i, field] of fields.entries()) {
      await fireEvent(screen.getByLabelText(field), 'focus');
      expect(shown(rules[i])).toBeTruthy();
    }
    // The whole of each rule is for whoever cannot see the short one turn.
    expect(screen.getByLabelText(fields[0]).props.accessibilityHint).toBe(en('auth.usernameRule', { min: USERNAME_MIN, max: USERNAME_MAX }));
    expect(screen.getByLabelText(fields[1]).props.accessibilityHint).toBe(en('auth.passwordRule', { min: PASSWORD_MIN }));
    expect(kept()).toBe(0);
    await type(fields[1], 'a'.repeat(PASSWORD_MIN));
    expect(kept()).toBe(1);
    await type(fields[0], 'ana');
    expect(kept()).toBe(2);
    await view.unmount();
  });

  it('names every broken field beside it, with no banner, until one is edited', async () => {
    await setWindow({ width: 390, height: 844 });
    const view = await app(<AuthScreen />);
    await register();
    await waitFor(() => expect(shownErrors()).toEqual([
      en('server.USERNAME_TOO_SHORT', { min: USERNAME_MIN }),
      en('server.EMAIL_INVALID'),
      en('server.PASSWORD_TOO_SHORT', { min: PASSWORD_MIN }),
    ]));
    expect(screen.queryByTestId('form-error')).toBeNull();

    await type(en('auth.passwordLabel'), 'abcd');
    expect(shownErrors()).toEqual([]);
    await view.unmount();
  });

  it('says over fields side by side the rule of the one in use, and what came of the form before it', async () => {
    const { keyboard, listens } = hearsKeyboard();
    await setWindow({ width: 852, height: 393, fontScale: 1 });
    const view = await app(<AuthScreen />);
    await press('tab', en('auth.tabRegister'));
    const rules = [en('auth.usernameRuleShort', { min: USERNAME_MIN, max: USERNAME_MAX }), en('auth.passwordRuleShort', { min: PASSWORD_MIN })];
    const shown = () => rules.filter((rule) => screen.queryByText(rule, { includeHiddenElements: true }));
    const focus = (label: string) => act(async () => void fireEvent(screen.getByLabelText(label), 'focus'));
    await focus(en('auth.usernameLabel'));
    await keyboard('Show', 209);
    expect(shown()).toEqual([rules[0]]);
    await focus(en('auth.passwordLabel'));
    expect(shown()).toEqual([rules[1]]);
    expect(screen.queryByTestId('rule-kept', { includeHiddenElements: true })).toBeNull();
    await type(en('auth.passwordLabel'), 'a'.repeat(PASSWORD_MIN));
    expect(screen.getByTestId('rule-kept', { includeHiddenElements: true })).toBeTruthy();
    await press('button', en('auth.submitRegister'));
    expect(shown()).toEqual([]);
    expect(screen.getByRole('alert')).toHaveTextContent(en('auth.missingFieldsRegister'));
    listens.mockRestore();
    await view.unmount();
  });

  it('shows one field at a time over a keyboard, loses nothing typed, and says there why it was refused', async () => {
    const { keyboard, listens } = hearsKeyboard();
    await setWindow({ width: 667, height: 375, fontScale: 1 });
    const view = await app(<AuthScreen />);
    await press('tab', en('auth.tabRegister'));
    const labels = [en('auth.usernameLabel'), en('auth.emailLabel'), en('auth.passwordLabel')];
    const inUse = () => labels.filter((label) => {
      for (let node = screen.getByLabelText(label).parent; node; node = node.parent) if (node.props.pointerEvents === 'none') return false;
      return true;
    });
    const focus = (label: string) => act(async () => void fireEvent(screen.getByLabelText(label), 'focus'));
    expect(inUse()).toEqual(labels);

    await focus(labels[0]);
    await keyboard('Show', 200);
    expect(inUse()).toEqual([labels[0]]);
    expect(screen.queryByRole('button', { name: en('auth.submitRegister') })).toBeNull();
    expect(screen.getByRole('button', { name: en('result.nextRound') })).toBeTruthy();
    for (const [i, label] of labels.entries()) {
      await focus(label);
      await type(label, `typed${i}`);
      expect(inUse()).toEqual([label]);
    }
    expect(labels.map((label) => screen.getByLabelText(label).props.value)).toEqual(['typed0', 'typed1', 'typed2']);

    await type(labels[0], '');
    await type(labels[1], '');
    await focus(labels[2]);
    await press('button', en('auth.submitRegister'));
    await focus(labels[0]);
    expect(screen.getByRole('alert')).toHaveTextContent(en('auth.missingFieldsRegister'));

    await keyboard('Hide', 0);
    expect(inUse()).toEqual(labels);
    listens.mockRestore();
    await view.unmount();
  });

  it('keeps the name and the key in their rows as the form turns to the other tab', async () => {
    await setWindow({ width: 852, height: 393, fontScale: 1 });
    const view = await app(<AuthScreen />);
    const height = () => StyleSheet.flatten(screen.getByTestId('card-fields').props.style).height;
    const before = height();
    expect(before).toBeGreaterThan(3 * 44);
    await press('tab', en('auth.tabRegister'));
    expect(height()).toBe(before);
    await view.unmount();
  });

  it('names a server that does not answer, signing in as signing up', async () => {
    route('POST', '/api/auth/login', unreachable);
    const view = await app(<AuthScreen />);
    await type(en('auth.usernameLabel'), 'Ana');
    await type(en('auth.passwordLabel'), 'e2e-test-pw');
    await press('button', en('auth.submitLogin'));
    await waitFor(() => expect(screen.getByTestId('form-error')).toHaveTextContent(en('auth.serverSilent')));
    await view.unmount();
  });

  it('keeps a refusal about no field of this form in the banner', async () => {
    route('POST', '/api/auth/register', refused({ locale: { code: 'INVALID_PAYLOAD', params: {} } }));
    const view = await app(<AuthScreen />);
    await register();
    await waitFor(() => expect(screen.getByTestId('form-error')).toBeTruthy());
    expect(screen.getByText(en('server.INVALID_PAYLOAD'))).toBeTruthy();
    expect(shownErrors()).toEqual([]);
    await view.unmount();
  });

  it('names a short new password on the reset form, which states the rule', async () => {
    await setWindow({ width: 390, height: 844 });
    route('POST', '/api/auth/reset-password', refused({ newPassword: { code: 'PASSWORD_TOO_SHORT', params: { min: PASSWORD_MIN } } }));
    const view = await app(<RecoverScreen />);
    await type(en('recover.emailLabel'), 'a@example.test');
    await press('button', en('recover.haveCodeAlready'));
    await act(async () => fireEvent(screen.getByLabelText(en('recover.newPasswordLabel')), 'focus'));
    expect(screen.getByText(en('auth.passwordRuleShort', { min: PASSWORD_MIN }), { includeHiddenElements: true })).toBeTruthy();
    await type(en('recover.codeA11yLabel'), 'ABCD-2345');
    await type(en('recover.newPasswordLabel'), 'abc');
    await press('button', en('common.save'));
    await waitFor(() => expect(shownErrors()).toEqual([en('server.PASSWORD_TOO_SHORT', { min: PASSWORD_MIN })]));
    await view.unmount();
  });
});
