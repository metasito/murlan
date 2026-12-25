// What the server refuses about a field is said beside that field, or over the form where a page is too low for it,
// once, and only until it is edited;
// the password rule is on the form before anything is sent.
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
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

  it('states each field\'s rule once it is typed in, before anything is sent, and only when signing up', async () => {
    const view = await app(<AuthScreen />);
    const rules = [en('auth.usernameRule', { min: USERNAME_MIN, max: USERNAME_MAX }), en('auth.passwordRule', { min: PASSWORD_MIN })];
    const fields = [en('auth.usernameLabel'), en('auth.passwordLabel')];
    const focus = (label: string) => fireEvent(screen.getByLabelText(label), 'focus');
    for (const field of fields) await focus(field);
    for (const rule of rules) expect(screen.queryByText(rule)).toBeNull();
    await press('tab', en('auth.tabRegister'));
    for (const [i, field] of fields.entries()) {
      await focus(field);
      expect(screen.getByText(rules[i])).toBeTruthy();
    }
    expect(screen.getByLabelText(en('auth.passwordLabel')).props.accessibilityHint).toBe(rules[1]);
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

  it('says over a form two fields wide why the field typed in was refused, the first until then', async () => {
    await setWindow({ width: 568, height: 320 });
    const view = await app(<AuthScreen />);
    await register();
    const reasons = [
      [en('auth.usernameLabel'), en('server.USERNAME_TOO_SHORT', { min: USERNAME_MIN })],
      [en('auth.emailLabel'), en('server.EMAIL_INVALID')],
      [en('auth.passwordLabel'), en('server.PASSWORD_TOO_SHORT', { min: PASSWORD_MIN })],
    ] as const;
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(reasons[0][1]));
    for (const [field, reason] of [...reasons].reverse()) {
      await act(async () => fireEvent(screen.getByLabelText(field), 'focus'));
      expect(screen.getByRole('alert')).toHaveTextContent(reason);
    }
    expect(shownErrors()).toEqual([]);
    for (const [field, reason] of reasons) expect(screen.getByLabelText(field).props.accessibilityHint).toBe(reason);

    await type(en('auth.passwordLabel'), 'abcd');
    expect(screen.queryByRole('alert')).toBeNull();
    for (const [field, reason] of reasons) expect(screen.getByLabelText(field).props.accessibilityHint).not.toBe(reason);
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
    await press('button', en('recover.haveCodeAlready'));
    await act(async () => fireEvent(screen.getByLabelText(en('recover.newPasswordLabel')), 'focus'));
    expect(screen.getByText(en('auth.passwordRule', { min: PASSWORD_MIN }))).toBeTruthy();
    await type(en('recover.codeA11yLabel'), 'tok');
    await type(en('recover.newPasswordLabel'), 'abc');
    await press('button', en('common.save'));
    await waitFor(() => expect(shownErrors()).toEqual([en('server.PASSWORD_TOO_SHORT', { min: PASSWORD_MIN })]));
    await view.unmount();
  });
});
