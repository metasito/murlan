import { afterEach, expect, it, jest } from '@jest/globals';
import { Dimensions, Image, PixelRatio, Platform } from 'react-native';
import { tableOfRooms } from '@/components/rooms/rooms';
import { TABLE_COPIES, tablePictures } from '@/components/table/tableArt';
import { fetchPictures } from '@/lib/pictures';

const { OS } = Platform;
afterEach(() => {
  Platform.OS = OS;
  jest.restoreAllMocks();
});

it.each(['web', 'native'])('fetches a cloth, its light, the groove and the two words a hand may bring ahead only on the web: %s', (on) => {
  const fetched = jest.spyOn(Image, 'prefetch').mockResolvedValue(true);
  if (on === 'web') Platform.OS = 'web';
  fetchPictures(tablePictures(['rosso'], 'it'));
  expect(fetched).toHaveBeenCalledTimes(on === 'web' ? 5 : 0);
});

it('fetches the cloth a table of this window is drawn from, not one of home drawn larger in it', () => {
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 1920, height: 1080, scale: 1, fontScale: 1 });
  jest.spyOn(PixelRatio, 'get').mockReturnValue(1);
  expect(tableOfRooms('rosso', 'it').at(-1)).toBe(TABLE_COPIES.rosso.table());
});
