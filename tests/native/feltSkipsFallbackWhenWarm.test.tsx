import { afterEach, beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';

jest.mock('@/components/table/feltFallback', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { FeltFallback: () => <View testID="felt-fallback" /> };
});

import { Felt } from '@/components/table/feltSkia.web';
import { markFeltWarm, resetFeltWarm } from '@/components/table/feltWarm';
import { TABLE_CENTRE, restingLamp } from '@/components/table/lampRig';
import type { LampRig } from '@/components/table/useLampRig';
import type { CardTable } from '@/components/table/useCardRects';
import { FeltGradients } from '@/lib/tokens';

const gpu = { getExtension: () => null, getParameter: () => 'NVIDIA GeForce' };

beforeEach(() => {
  (globalThis as Record<string, unknown>).document = { createElement: () => ({ getContext: () => gpu }) };
  resetFeltWarm();
});

afterEach(() => {
  delete (globalThis as Record<string, unknown>).document;
});

const mount = async () => {
  const rig = { lamp: makeMutable(restingLamp(TABLE_CENTRE, 0.75)), sx: 1, sy: 1 } as unknown as LampRig;
  const view = await render(<Felt rig={rig} stops={FeltGradients.verde} pool={TABLE_CENTRE} ready={false} onReady={() => {}} cards={{} as CardTable} />);
  await act(() => new Promise<void>((frame) => requestAnimationFrame(() => frame())));
  return view;
};

describe('the web felt on a GPU device', () => {
  it('holds the fallback until Skia is ready while CanvasKit is cold', async () => {
    const view = await mount();
    expect(screen.getByTestId('felt-fallback')).toBeTruthy();
    await view.unmount();
  });

  it('mounts no fallback once the warm-up has loaded CanvasKit', async () => {
    markFeltWarm();
    const view = await mount();
    expect(screen.queryByTestId('felt-fallback')).toBeNull();
    expect(screen.queryByTestId('felt-level-shade')).toBeNull();
    await view.unmount();
  });
});
