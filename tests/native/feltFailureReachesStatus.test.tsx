import { afterEach, beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';

jest.mock('@/components/table/feltFallback', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { FeltFallback: () => <View testID="felt-fallback" /> };
});

import { Felt } from '@/components/table/feltSkia.web';
import { canvasKitStatus, setCanvasKitStatus } from '@/components/table/canvasKitState';
import { TABLE_CENTRE, restingLamp } from '@/components/table/lampRig';
import type { LampRig } from '@/components/table/useLampRig';
import type { CardTable } from '@/components/table/useCardRects';
import { FeltGradients } from '@/lib/tokens';

beforeEach(() => {
  const gpu = { getExtension: () => null, getParameter: () => 'NVIDIA GeForce' };
  (globalThis as Record<string, unknown>).document = { createElement: () => ({ getContext: () => gpu }) };
  setCanvasKitStatus('loaded');
});

afterEach(() => {
  delete (globalThis as Record<string, unknown>).document;
  setCanvasKitStatus('unknown');
});

// Jest cannot run the lazy Skia chunk's dynamic import(), so the chunk throws: a real failure for Felt to report.
describe('a warm table whose Skia chunk fails', () => {
  it('sets the failed status through Felt and gets the fallback back', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const rig = { lamp: makeMutable(restingLamp(TABLE_CENTRE, 0.75)), sx: 1, sy: 1 } as unknown as LampRig;
    const view = await render(<Felt rig={rig} stops={FeltGradients.verde} pool={TABLE_CENTRE} ready={false} onReady={() => {}} cards={{} as CardTable} />);
    await act(() => new Promise<void>((frame) => requestAnimationFrame(() => frame())));
    expect(canvasKitStatus()).toBe('failed');
    expect(screen.getByTestId('felt-fallback')).toBeTruthy();
    await view.unmount();
  });
});
