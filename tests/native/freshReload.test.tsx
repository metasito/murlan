// tests/native/freshReload.test.tsx — on the web, each screen that reloads the app lets go of the
// service worker first: a kept build that is refused or incomplete would load itself again.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { Platform } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { en as locale } from '@/locales/en';

const mockSteps: string[] = [];
jest.mock('expo', () => ({ ...jest.requireActual<object>('expo'), reloadAppAsync: async () => void mockSteps.push('reload') }));
jest.mock('@/lib/device/freshReload', () => jest.requireActual<object>('../../lib/device/freshReload.web'));
jest.mock('@/lib/device/getUpdate', () => jest.requireActual<object>('../../lib/device/getUpdate.web'));

import { ErrorFallback } from '@/components/ErrorFallback';
import { PageFailed } from '@/components/PageFailed';
import { UpdateRequired } from '@/components/UpdateRequired';
import { requireUpdate } from '@/lib/updateRequired';

const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, right: 0, bottom: 0, left: 0 } };
const os = Platform.OS;
const navigatorBefore = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
const unregister = async () => mockSteps.push('unregister');

beforeEach(() => {
  mockSteps.length = 0;
  Platform.OS = 'web';
  // A figure is fetched by the browser's own means, which the runner has none of.
  Object.assign(window, { Image: class { decode = async () => {}; } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serviceWorker: { getRegistration: async () => ({ unregister }) } } });
});
afterEach(() => {
  Platform.OS = os;
  Object.defineProperty(globalThis, 'navigator', navigatorBefore);
});

describe('a reload on the web', () => {
  it.each([
    ['a failed page', 'common.retry', () => <PageFailed />],
    ['the crash screen', 'errorFallback.restart', () => <ErrorFallback error={new Error('boom')} resetError={() => {}} leaveTable={async () => {}} />],
    ['a refused build', 'updateRequired.reload', () => (requireUpdate(), <UpdateRequired />)],
  ] as const)('drops the worker first: %s', async (_, button, screen) => {
    const view = await render(<SafeAreaProvider initialMetrics={METRICS}>{screen()}</SafeAreaProvider>);
    await fireEvent.press(view.getByRole('button', { name: locale[button] }));
    await waitFor(() => expect(mockSteps).toEqual(['unregister', 'reload']));
    await view.unmount();
  });
});
