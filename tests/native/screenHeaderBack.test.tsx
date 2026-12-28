// tests/native/screenHeaderBack.test.tsx — a screen opened from a link has no
// history under it, and its back control still has to leave.
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const mockRouter = { canGoBack: jest.fn(() => true), back: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
}));

import { ScreenHeader } from '@/components/ScreenHeader';

const INSETS = {
  wrapper: ({ children }: { children: React.ReactNode }) => (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>{children}</SafeAreaProvider>
  ),
};

describe('the header title', () => {
  it('is a heading', async () => {
    await render(<ScreenHeader title="Lobby" backLabel="Back" />, INSETS);
    expect(screen.getByRole('header')).toHaveTextContent('Lobby');
  });
});

describe('the header back control', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouter.canGoBack.mockReturnValue(true);
  });

  it('goes back when there is somewhere to go', async () => {
    await render(<ScreenHeader title="Lobby" backLabel="Back" />, INSETS);
    await fireEvent.press(screen.getByLabelText('Back'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('goes home when the screen is the first in the stack', async () => {
    mockRouter.canGoBack.mockReturnValue(false);
    await render(<ScreenHeader title="Lobby" backLabel="Back" />, INSETS);
    await fireEvent.press(screen.getByLabelText('Back'));
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });
});
