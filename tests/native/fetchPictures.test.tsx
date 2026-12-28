import { Asset } from 'expo-asset';
import { afterEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { Image, PixelRatio, Platform, StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { Portrait, portraitPictures } from '@/components/parts/Portrait';
import { sharpTableOf } from '@/components/rooms/rooms';
import { TABLE_COPIES, tablePictures } from '@/components/table/tableArt';
import { pastWindow } from '@/components/boxStyle';
import { TABLE_FELT_IDS } from '@/lib/cosmetics';
import { useOrientedWindow, useWholeWindow, WindowZoom } from '@/lib/device/orientation';
import { setWindow } from './harness/env';
import { fetchPictures } from '@/lib/pictures';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GameTable } from '@/components/GameTable';
import { freshDeal } from './helpers/dealTurnTable';

const { OS } = Platform;
const NONE = { top: 0, right: 0, bottom: 0, left: 0 };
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
  expect(sharpTableOf('online', 'rosso', seen.whole!, NONE)).toBe(TABLE_COPIES.rosso.table());
  expect(sharpTableOf('online', 'rosso', seen.menu!, NONE)).not.toBe(TABLE_COPIES.rosso.table());
  expect(sharpTableOf('passAndPlay', null, seen.whole!, NONE)).toBe(TABLE_COPIES.petrolio.table());
});

it.each([[874, 402, 62, 21], [912, 420, 68, 21], [852, 343, 59, 21], [956, 390, 62, 21], [932, 430, 0, 0]] as const)('fetches the copy of a cloth the table draws, %sx%s with %s beside it', async (width, height, side, bottom) => {
  await setWindow({ width, height, scale: 3 });
  const insets = { top: 0, right: side, bottom, left: side };
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width, height }, insets }}>
      <GameTable gameState={freshDeal()} viewerSeat={0} onPlay={() => {}} onPass={() => {}} onQuit={() => {}} onExchangeGive={() => {}} />
    </SafeAreaProvider>
  );
  const drawn = screen.getByTestId('table-picture', { includeHiddenElements: true }).props.source as number;
  // The room's plain colour goes past the window on every side: tests/ui-rules/clothCopy.test.ts holds that no landing shows its edge.
  expect(StyleSheet.flatten(screen.getByTestId('table-room', { includeHiddenElements: true }).props.style)).toMatchObject(pastWindow);
  const cloth = TABLE_FELT_IDS.find((id) => Object.values(TABLE_COPIES[id]).some((of) => of() === drawn))!;
  expect(drawn).not.toBe(TABLE_COPIES[cloth].whole());
  expect(sharpTableOf('offline', cloth, { width, height }, insets)).toBe(drawn);
});

it.each([[60, 'small'], [400, 'large']] as const)('fetches for a portrait %s wide what drawing one asks for: its %s pictures', async (w, size) => {
  const { container } = await render(<Portrait name="Ana" w={w} />);
  const drawn = container.queryAll((node) => node.type === 'Image' && node.props.source !== undefined).map((node) => node.props.source);
  expect(drawn.length).toBeGreaterThanOrEqual(4);
  const ahead = portraitPictures(w, PixelRatio.get());
  for (const source of drawn) expect(ahead).toContainEqual(source);
  expect(ahead.length).toBe(size === 'small' ? 13 : 26);
});
