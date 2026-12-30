// tests/native/resumeOnline.test.tsx — "Torna al menu" on the replaced-session notice leaves the
// socket shut; entering the online screens is the player's own act that takes it back, and
// nothing else does.
import { describe, it, expect, jest } from '@jest/globals';
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { act, fireEvent } from '@testing-library/react-native';
import { en as locale } from '@/locales/en';
import { useResumeOnline, useSessionReplaced } from '@/context/SocketContext';
import { renderApp } from './harness/renderApp';
import { lastSocket } from './mocks/socketIo';

function Online({ leave }: { leave: () => void }) {
  const { leaveWith } = useSessionReplaced();
  useResumeOnline();
  useEffect(() => {
    leaveWith(leave);
    return () => leaveWith(null);
  }, [leaveWith, leave]);
  return null;
}

function Screens() {
  const [online, setOnline] = useState(true);
  const leave = useCallback(() => setOnline(false), []);
  return (
    <>
      <Pressable accessibilityLabel="enter" onPress={() => setOnline(true)}>
        <Text>enter</Text>
      </Pressable>
      {online ? <Online leave={leave} /> : null}
    </>
  );
}

describe('leaving the replaced-session notice', () => {
  it('stays offline until the player enters the online screens', async () => {
    jest.useFakeTimers();
    const view = await renderApp(<Screens />, { user: { id: 'u1', username: 'Ana' }, connected: true });
    await act(async () => {
      lastSocket().serverEmit('socket:error', { code: 'SESSION_REPLACED', message: 'x' });
    });

    await act(async () => {
      fireEvent.press(view.getByLabelText(locale['common.backToMenu']));
    });
    expect(view.queryByText(locale['sessionReplaced.title'])).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(60_000);
    });
    expect(lastSocket().connect).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(view.getByLabelText('enter'));
    });
    expect(lastSocket().connect).toHaveBeenCalledTimes(1);

    await act(async () => {
      view.unmount();
    });
    jest.useRealTimers();
  });
});
