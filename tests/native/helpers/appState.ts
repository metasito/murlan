import { act } from '@testing-library/react-native';
import { jest } from '@jest/globals';
import { AppState, type AppStateStatus } from 'react-native';

/** Moves the app to `state` and tells everything that listens, as the platform does. */
export async function moveApp(state: AppStateStatus) {
  AppState.currentState = state;
  const told = jest.mocked(AppState.addEventListener).mock.calls.filter(([event]) => event === 'change');
  await act(async () => told.forEach(([, handler]) => (handler as (state: AppStateStatus) => void)(state)));
}
