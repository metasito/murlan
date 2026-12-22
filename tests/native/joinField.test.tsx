import { it, expect, jest } from '@jest/globals';
import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { setWindow } from './harness/env';
import { renderAppHook } from './harness/renderApp';
import { en } from '@/locales/en';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useSegments: () => ['(online)'],
}));

import OnlineLobbyScreen from '@/app/(online)/index';
import { useInvites } from '@/context/SocketContext';

it('the join field keeps a whole code out of a loose paste, and Join waits for one', async () => {
  await setWindow({ width: 390, height: 844 });
  const view = await renderAppHook(useInvites, {
    user: { id: 'u1', username: 'me' },
    online: true,
    follow: true,
    wrap: (probe) => (
      <>
        {probe}
        <OnlineLobbyScreen />
      </>
    ),
  });
  await fireEvent.press(screen.getByRole('button', { name: en['onlineLobby.enterRoomCode'] }));
  const field = () => screen.getByLabelText(en['onlineLobby.roomCodeA11yLabel']);
  const join = () => screen.getByRole('button', { name: en['onlineLobby.enter'] });

  await fireEvent.changeText(field(), 'abc12');
  expect(join()).toBeDisabled();
  await fireEvent.changeText(field(), '  abc1234');
  expect(field().props.value).toBe('ABC123');
  expect(join()).toBeEnabled();
  await fireEvent.press(join());
  expect(view.socket().sentAs('room:join')).toEqual([expect.objectContaining({ code: 'ABC123' })]);
  await view.unmount();
});
