import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
}));

const mockLoops = { n: 0 };
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual<typeof import('react-native-reanimated')>('react-native-reanimated');
  return {
    __esModule: true,
    ...actual,
    default: actual.default,
    withRepeat: (...args: Parameters<typeof actual.withRepeat>) => {
      mockLoops.n += 1;
      return actual.withRepeat(...args);
    },
  };
});

jest.mock('@/components/SettingsModal', () => ({ SettingsModal: () => null }));
import HomeScreen from '@/app/index';
import { screen } from '@testing-library/react-native';
import { renderApp } from './harness/renderApp';

describe('the home menu', () => {
  it('starts nothing that repeats, whoever is looking', async () => {
    const r = await renderApp(<HomeScreen />);
    expect(screen.getAllByTestId('home-mode-tile')).toHaveLength(3);
    expect(mockLoops.n).toBe(0);
    await r.unmount();
  });
});
