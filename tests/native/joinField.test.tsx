import { it, expect, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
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
  const field = () => screen.getByLabelText(en['onlineLobby.roomCodeA11yLabel']);
  const join = () => screen.queryByRole('button', { name: en['onlineLobby.enter'] });

  await fireEvent.changeText(field(), 'abc12');
  expect(join()).toBeDisabled();
  await fireEvent.changeText(field(), '  abc1234');
  expect(field().props.value).toBe('ABC123');
  expect(join()).toBeEnabled();

  // A whole code has no next letter: the last one keeps the mark, or a keyboard's focus shows nowhere.
  const marked = () => screen.getAllByTestId('code-hollow', { includeHiddenElements: true }).map((tile) => StyleSheet.flatten(tile.props.style).outlineWidth > 0);
  expect(marked()).toEqual([false, false, false, false, false, false]);
  await fireEvent(field(), 'focus');
  expect(marked()).toEqual([false, false, false, false, false, true]);

  // Pasted whole, a code may still be to watch by: only its keys go anywhere.
  expect(view.socket().sentAs('room:join')).toEqual([]);
  await fireEvent.press(join()!);
  expect(view.socket().sentAs('room:join')).toEqual([expect.objectContaining({ code: 'ABC123' })]);
  await view.unmount();
});
