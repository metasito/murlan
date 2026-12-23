import { afterEach, beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';

jest.mock('@/components/table/feltFallback', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { FeltFallback: () => <View testID="felt-fallback" /> };
});

// Jest cannot run the lazy Skia chunk's dynamic import(), and Felt would read that error as a failed load.
// Felt's own writes are ignored here; the test sets the status itself.
jest.mock('@/components/table/canvasKitState', () => ({
  ...jest.requireActual<object>('@/components/table/canvasKitState'),
  setCanvasKitStatus: () => {},
}));

import { Felt, SkiaLoadFailed } from '@/components/table/feltSkia.web';
const { setCanvasKitStatus } = jest.requireActual<typeof import('@/components/table/canvasKitState')>('@/components/table/canvasKitState');
import { TABLE_CENTRE, restingLamp } from '@/components/table/lampRig';
import type { LampRig } from '@/components/table/useLampRig';
import type { CardTable } from '@/components/table/useCardRects';
import { FeltGradients } from '@/lib/tokens';

const gpu = { getExtension: () => null, getParameter: () => 'NVIDIA GeForce' };

beforeEach(() => {
  (globalThis as Record<string, unknown>).document = { createElement: () => ({ getContext: () => gpu }) };
  setCanvasKitStatus('unknown');
});

afterEach(() => {
  delete (globalThis as Record<string, unknown>).document;
});

const ends = makeMutable(0);
const mount = async () => {
  ends.value = 0;
  const rig = { lamp: makeMutable(restingLamp(TABLE_CENTRE, 0.75)), tracks: { ends }, sx: 1, sy: 1 } as unknown as LampRig;
  return render(<Felt rig={rig} stops={FeltGradients.verde} pool={TABLE_CENTRE} ready={false} onReady={() => {}} cards={{} as CardTable} />);
};

describe('the web felt on a GPU device', () => {
  it('holds the fallback until Skia is ready while CanvasKit is cold', async () => {
    const view = await mount();
    expect(screen.getByTestId('felt-fallback')).toBeTruthy();
    expect(screen.queryByTestId('felt-flat')).toBeNull();
    await act(() => new Promise<void>((frame) => requestAnimationFrame(() => frame())));
    expect(ends.value).toBe(0);
    await view.unmount();
  });

  it('lays a flat cloth, not the fallback, under Skia once CanvasKit has loaded', async () => {
    setCanvasKitStatus('loaded');
    const view = await mount();
    expect(screen.queryByTestId('felt-fallback')).toBeNull();
    expect(screen.queryByTestId('felt-level-shade')).toBeNull();
    expect(screen.getByTestId('felt-flat').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ backgroundColor: FeltGradients.verde[2] })]));
    await view.unmount();
  });

  it('brings the fallback back when the load fails after the table mounted warm', async () => {
    setCanvasKitStatus('loaded');
    const view = await mount();
    expect(ends.value).toBe(0);
    await act(async () => setCanvasKitStatus('failed'));
    expect(ends.value).not.toBe(0);
    expect(screen.getByTestId('felt-fallback')).toBeTruthy();
    expect(screen.queryByTestId('felt-flat')).toBeNull();
    await view.unmount();
  });

  it('reports a chunk that throws, so the fallback can return', async () => {
    const onFail = jest.fn();
    const Boom = () => {
      throw new Error('chunk');
    };
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const view = await render(<SkiaLoadFailed onFail={onFail}><Boom /></SkiaLoadFailed>);
    expect(onFail).toHaveBeenCalledTimes(1);
    await view.unmount();
  });
});
