import { beforeEach, describe, it, expect, jest } from '@jest/globals';

const loadSkiaWeb = jest.fn<() => Promise<void>>();

jest.mock('@shopify/react-native-skia/lib/module/specs/NativeSkiaModule', () => ({ __esModule: true, default: {} }));
jest.mock('@shopify/react-native-skia/lib/module/web', () => ({ LoadSkiaWeb: () => loadSkiaWeb(), WithSkiaWeb: () => null }));
jest.mock('@/components/table/skiaCanvases', () => ({}));

type Boundary = typeof import('@/components/table/feltSkiaBoundary');
let boundary: Boundary;

beforeEach(() => {
  loadSkiaWeb.mockReset();
  jest.isolateModules(() => {
    boundary = require('@/components/table/feltSkiaBoundary');
  });
});

describe('CanvasKit loading', () => {
  it('retries once at table mount after a failed load, and the retry answers true', async () => {
    loadSkiaWeb.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(undefined);
    expect(await boundary.canvasKitLoads()).toBe(false);
    expect(await boundary.canvasKitLoadsAtMount()).toBe(true);
    expect(loadSkiaWeb).toHaveBeenCalledTimes(2);
  });

  it('keeps a second failure cached, so a table mounting again does not load again', async () => {
    loadSkiaWeb.mockRejectedValue(new Error('network'));
    expect(await boundary.canvasKitLoads()).toBe(false);
    expect(await boundary.canvasKitLoadsAtMount()).toBe(false);
    expect(await boundary.canvasKitLoadsAtMount()).toBe(false);
    expect(loadSkiaWeb).toHaveBeenCalledTimes(2);
  });

  it('never loads again after a success', async () => {
    loadSkiaWeb.mockResolvedValue(undefined);
    expect(await boundary.canvasKitLoads()).toBe(true);
    expect(await boundary.canvasKitLoadsAtMount()).toBe(true);
    expect(loadSkiaWeb).toHaveBeenCalledTimes(1);
  });
});
