import { describe, it, expect, jest } from '@jest/globals';
import React, { Suspense } from 'react';
import { render, screen } from '@testing-library/react-native';
import { View } from 'react-native';

jest.mock('@/components/table/feltSkiaBoundary', () => ({
  __esModule: true,
  canvasKitLoads: () => Promise.resolve(false),
  canvasKitLoadsAtMount: () => Promise.resolve(true),
}));

import { skiaPiece } from '@/components/table/feltSkia.web';

describe('a table mounting its Skia piece', () => {
  it('asks the loader that retries a failed CanvasKit load', async () => {
    const Piece = skiaPiece<object>(() => () => <View testID="skia-piece" />);
    await render(
      <Suspense fallback={null}>
        <Piece />
      </Suspense>,
    );
    expect(await screen.findByTestId('skia-piece')).toBeTruthy();
  });
});
