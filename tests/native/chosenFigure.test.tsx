// tests/native/chosenFigure.test.tsx — a figure is kept from whatever the server says of a name, and chosen on the profile.
import { beforeEach, expect, it, jest } from '@jest/globals';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({}),
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
}));

import React from 'react';
import { act, fireEvent, renderHook, waitFor } from '@testing-library/react-native';
import { learnFigures, useChosenFigures } from '@/lib/chosenFigures';
import { FIGURE_COUNT } from '@/shared/figure';
import { DEFAULT_LOCALE, translate } from '@/shared/i18n';
import { queriesSettled, renderApp } from './harness/renderApp';
import { httpRequests, route } from './mocks/http';

const ProfileScreen = require('@/app/profile').default as React.ComponentType;
const t = (key: Parameters<typeof translate>[1]) => translate(DEFAULT_LOCALE, key);

beforeEach(() => {
  route('GET', '/api/stats/me', { status: 500 });
  route('GET', '/api/stats/history', { status: 500 });
  route('GET', '/api/ratings/me', { status: 500 });
});

it('keeps what each answer says of each name in it, and forgets a choice the server takes back', async () => {
  const { result } = await renderHook(() => useChosenFigures());
  await act(async () => learnFigures({ players: [{ username: 'Dea', figure: 7 }, { username: 'Bora' }], rows: [{ participants: [{ name: 'Ilir', figure: 3 }] }], fromUsername: 'Mira', figure: 4 }));
  expect(Object.fromEntries(result.current)).toEqual({ dea: 7, ilir: 3, mira: 4 });
  const before = result.current;
  await act(async () => learnFigures([{ username: 'dea', figure: 7 }, { username: 'Ilir' }]));
  expect(result.current).toBe(before);
  // A ranking read a while ago does not undo a choice, and still tells of whoever is new here.
  await act(async () => learnFigures([{ username: 'Dea', figure: 2 }, { username: 'Mira', figure: null }, { username: 'Teuta', figure: 5 }], true));
  expect(Object.fromEntries(result.current)).toEqual({ dea: 7, ilir: 3, mira: 4, teuta: 5 });
  // A name another account has taken over, and a figure only a later version draws.
  await act(async () => learnFigures([{ username: 'Dea', figure: null }, { username: 'Ilir', figure: FIGURE_COUNT }]));
  expect(Object.fromEntries(result.current)).toEqual({ mira: 4, teuta: 5 });
});

it('saves the hat and the colour chosen on the profile, and nothing on Cancel', async () => {
  const me = { id: 'u1', username: 'Ana', figure: 0 };
  route('POST', '/api/users/me/figure', { body: { ...me, figure: 12 } });
  const view = await renderApp(<ProfileScreen />, { user: me });
  await queriesSettled();
  const posted = () => httpRequests().filter(({ path }) => path === '/api/users/me/figure').map(({ body }) => body);

  await fireEvent.press(await view.findByTestId('btn-figure'));
  await fireEvent.press(view.getByLabelText(t('profile.hatTopper')));
  await fireEvent.press(view.getByLabelText(t('common.cancel')));
  expect(posted()).toEqual([]);

  await fireEvent.press(view.getByTestId('btn-figure'));
  await fireEvent.press(view.getByLabelText(t('profile.hatNightcap')));
  await fireEvent.press(view.getByLabelText(t('profile.colourIvory')));
  await fireEvent.press(view.getByLabelText(t('common.save')));
  await waitFor(() => expect(view.queryByTestId('figure-choice')).toBeNull());
  expect(posted()).toEqual([{ figure: 12 }]);
  await view.unmount();
});
