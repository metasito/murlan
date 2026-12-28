// tests/native/bannerStaysUntilPressed.test.tsx — a sticky banner is taken down by a press, never by time.
import { describe, it, expect, jest, afterEach } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import NotificationBanner from '@/components/NotificationBanner';
import type { NotificationData } from '@/context/NotificationContext';

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 24, left: 0, right: 0, bottom: 0 },
};

describe('a sticky notification banner', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('outlasts any reading time, and goes when pressed', async () => {
    jest.useFakeTimers();
    const onPress = jest.fn();
    const onDismiss = jest.fn();
    const sticky: NotificationData = { type: 'game_error', title: 'Stuck', message: 'Tap', sticky: true, onPress };
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <NotificationBanner over="table" notification={sticky} onDismiss={onDismiss} />
      </SafeAreaProvider>
    );

    for (let s = 0; s < 120; s++) {
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
    }
    expect(onDismiss).not.toHaveBeenCalled();

    await act(async () => fireEvent.press(r.getByRole('button', { name: 'Stuck. Tap' })));
    for (let s = 0; s < 2; s++) {
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
    }
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalled();
    await r.unmount();
  });
});
