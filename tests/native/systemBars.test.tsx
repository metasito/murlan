// tests/native/systemBars.test.tsx — the phone's own bar of clock and battery is off every page. iOS is told in app.json,
// which Android does not read: there it was drawn over the page and took a strip off the table's height.
import { expect, it, jest } from '@jest/globals';
import React from 'react';
import { StatusBar } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NotificationProvider } from '@/context/NotificationContext';

jest.mock('expo-router', () => {
  const shown = ({ children }: { children?: unknown }) => children ?? null;
  const Stack = Object.assign(shown, { Screen: () => null, Protected: shown });
  return { Stack, usePathname: () => '/', useSegments: () => [], useGlobalSearchParams: () => ({}), router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() } };
});

const { RootLayoutNav } = require('@/app/_layout') as typeof import('@/app/_layout');

it("hides the phone's status bar", async () => {
  const pushed = jest.spyOn(StatusBar, 'pushStackEntry');
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <NotificationProvider>
        <RootLayoutNav />
      </NotificationProvider>
    </SafeAreaProvider>
  );
  await act(async () => {});
  expect(pushed).toHaveBeenCalledWith(expect.objectContaining({ hidden: true }));
});
