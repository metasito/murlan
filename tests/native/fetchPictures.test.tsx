import { Asset } from 'expo-asset';
import { afterEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { Image, PixelRatio, Platform } from 'react-native';
import { render } from '@testing-library/react-native';
import { Portrait, portraitPictures } from '@/components/parts/Portrait';
import { sharpTableOf } from '@/components/rooms/rooms';
import { TABLE_COPIES, tablePictures } from '@/components/table/tableArt';
import { useOrientedWindow, useWholeWindow, WindowZoom } from '@/lib/device/orientation';
import { setWindow } from './harness/env';
import { fetchPictures } from '@/lib/pictures';

const { OS } = Platform;
afterEach(() => {
  Platform.OS = OS;
  jest.restoreAllMocks();
});

it.each(['web', 'native'])('fetches a cloth, its light, the lamps, the pieces and the two words a hand may bring ahead only on the web: %s', (on) => {
  const fetched = jest.spyOn(Image, 'prefetch').mockResolvedValue(true);
  // Jest stands every file in for one asset, and one address is fetched once.
  jest.spyOn(Asset, 'fromModule').mockImplementation((picture) => ({ uri: `picture-${picture}` }) as Asset);
  if (on === 'web') Platform.OS = 'web';
  const pictures = tablePictures(['rosso'], 'it').map((_, i) => i);
  fetchPictures([...pictures, ...pictures]);
  expect(fetched).toHaveBeenCalledTimes(on === 'web' ? 11 : 0);
});

it('fetches the cloth a table of this window is drawn from, not one of the smaller one home is laid out in', async () => {
  Platform.OS = 'web';
  jest.spyOn(PixelRatio, 'get').mockReturnValue(1);
  await setWindow({ width: 1920, height: 1080 });
  const seen: Record<string, { width: number; height: number }> = {};
  const Menu = () => {
    Object.assign(seen, { menu: useOrientedWindow(), whole: useWholeWindow() });
    return null;
  };
  await render(<WindowZoom><Menu /></WindowZoom>);
  expect(seen.menu!.width).toBeLessThan(1920);
  expect(sharpTableOf('online', 'rosso', seen.whole!)).toBe(TABLE_COPIES.rosso.table());
  expect(sharpTableOf('online', 'rosso', seen.menu!)).not.toBe(TABLE_COPIES.rosso.table());
  expect(sharpTableOf('passAndPlay', null, seen.whole!)).toBe(TABLE_COPIES.petrolio.table());
});

it.each([[60, 'small'], [400, 'large']] as const)('fetches for a portrait %s wide what drawing one asks for: its %s pictures', async (w, size) => {
  const { container } = await render(<Portrait name="Ana" w={w} />);
  const drawn = container.queryAll((node) => node.type === 'Image' && node.props.source !== undefined).map((node) => node.props.source);
  expect(drawn.length).toBeGreaterThanOrEqual(4);
  const ahead = portraitPictures(w, PixelRatio.get());
  for (const source of drawn) expect(ahead).toContainEqual(source);
  expect(ahead.length).toBe(size === 'small' ? 13 : 26);
});
