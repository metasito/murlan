import { afterEach, expect, it, jest } from '@jest/globals';
import { Image, Platform } from 'react-native';
import { tablePictures } from '@/components/table/tableArt';
import { fetchPictures } from '@/lib/pictures';

const { OS } = Platform;
afterEach(() => {
  Platform.OS = OS;
  jest.restoreAllMocks();
});

it.each(['web', 'native'])('fetches a cloth, its lights, the groove and the two words a hand may bring ahead only on the web: %s', (on) => {
  const fetched = jest.spyOn(Image, 'prefetch').mockResolvedValue(true);
  if (on === 'web') Platform.OS = 'web';
  fetchPictures(tablePictures(['rosso'], 'it'));
  expect(fetched).toHaveBeenCalledTimes(on === 'web' ? 7 : 0);
});
