import { beforeEach, describe, it, expect, jest } from '@jest/globals';

const mockLoadSkiaWeb = jest.fn<() => Promise<void>>();

jest.mock('@shopify/react-native-skia/lib/module/specs/NativeSkiaModule', () => ({ __esModule: true, default: {} }));
jest.mock('@shopify/react-native-skia/lib/module/web', () => ({ LoadSkiaWeb: () => mockLoadSkiaWeb(), WithSkiaWeb: () => null }));
jest.mock('@/components/table/skiaCanvases', () => ({}));

type Boundary = typeof import('@/components/table/feltSkiaBoundary');
let boundary: Boundary;

beforeEach(() => {
  mockLoadSkiaWeb.mockReset();
  jest.isolateModules(() => {
    boundary = require('@/components/table/feltSkiaBoundary');
  });
});

describe('CanvasKit loading', () => {
  it('retries once at table mount after a failed load, and the retry answers true', async () => {
    mockLoadSkiaWeb.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(undefined);
    expect(await boundary.canvasKitLoads()).toBe(false);
    expect(await boundary.canvasKitLoadsAtMount()).toBe(true);
    expect(mockLoadSkiaWeb).toHaveBeenCalledTimes(2);
  });

  it('keeps a second failure cached, so a table mounting again does not load again', async () => {
    mockLoadSkiaWeb.mockRejectedValue(new Error('network'));
    expect(await boundary.canvasKitLoads()).toBe(false);
    expect(await boundary.canvasKitLoadsAtMount()).toBe(false);
    expect(await boundary.canvasKitLoadsAtMount()).toBe(false);
    expect(mockLoadSkiaWeb).toHaveBeenCalledTimes(2);
  });

  it('shares one retry between tables mounting together after a failure', async () => {
    mockLoadSkiaWeb.mockRejectedValueOnce(new Error('network')).mockResolvedValue(undefined);
    expect(await boundary.canvasKitLoads()).toBe(false);
    const both = await Promise.all([boundary.canvasKitLoadsAtMount(), boundary.canvasKitLoadsAtMount()]);
    expect(both).toEqual([true, true]);
    expect(mockLoadSkiaWeb).toHaveBeenCalledTimes(2);
  });

  it('never loads again after a success', async () => {
    mockLoadSkiaWeb.mockResolvedValue(undefined);
    expect(await boundary.canvasKitLoads()).toBe(true);
    expect(await boundary.canvasKitLoadsAtMount()).toBe(true);
    expect(mockLoadSkiaWeb).toHaveBeenCalledTimes(1);
  });
});
