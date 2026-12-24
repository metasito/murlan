import { afterEach, beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';
import { getAnimatedStyle } from './harness/animatedStyle';

jest.mock('@/components/table/feltFallback', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { FeltFallback: () => <View testID="felt-fallback" /> };
});

jest.mock('@/components/table/feltSkiaBoundary', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { __esModule: true, default: () => <View testID="felt-skia" /> };
});

import { Felt } from '@/components/table/feltSkia.web';
import { TABLE_CENTRE, restingLamp } from '@/components/table/lampRig';
import { SHADE_MAX } from '@/components/table/feltShader';
import type { LampRig } from '@/components/table/useLampRig';
import type { CardTable } from '@/components/table/useCardRects';
import { FeltGradients } from '@/lib/tokens';

const createElement = jest.fn((_tag: string) => ({ getContext: () => null }));

beforeEach(() => {
  // A browser whose WebGL cannot draw on the GPU: the fallback is the felt for good.
  (globalThis as Record<string, unknown>).document = { createElement };
});

afterEach(() => {
  delete (globalThis as Record<string, unknown>).document;
});

const nextFrame = () => act(() => new Promise<void>((frame) => requestAnimationFrame(() => frame())));

describe('the web fallback felt', () => {
  it('stays where WebGL draws on the CPU, and darkens with the lamp level as the Skia felt does, and lets a resting rig stop', async () => {
    const lamp = makeMutable(restingLamp(TABLE_CENTRE, 0.75));
    const ends = makeMutable(0);
    const rig = { lamp, tracks: { ends }, sx: 1, sy: 1 } as unknown as LampRig;
    const cards = {} as CardTable;
    const view = await render(<Felt rig={rig} stops={FeltGradients.verde} pool={TABLE_CENTRE} ready={false} onReady={() => {}} cards={cards} />);
    expect(ends.value).toBe(0);
    await nextFrame();
    expect(ends.value).not.toBe(0);

    expect(createElement).toHaveBeenCalledWith('canvas');
    expect(screen.queryByTestId('felt-skia')).toBeNull();
    expect(screen.getByTestId('felt-fallback')).toBeTruthy();
    const opacity = getAnimatedStyle(screen.getByTestId('felt-level-shade')).opacity as number;
    expect(opacity).toBeCloseTo((1 - 0.75) * SHADE_MAX, 6);
    await view.unmount();
    expect(ends.value).toBe(0);
  });
});
