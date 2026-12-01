// tests/native/localeLoadFailure.test.tsx — a catalogue that cannot be fetched leaves the app in the
// language it was showing, and picking it again retries.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { describe, expect, it, jest } from '@jest/globals';

import { getLocale, initLocale, setLocale, t } from '@/lib/i18n';
import { loadCatalog } from '@/lib/localeCatalogs';
import { LOCALE_KEY } from '@/lib/storageKeys';
import { en } from '@/locales/en';
import { sq } from '@/locales/sq';

jest.mock('@/lib/localeCatalogs', () => ({ loadCatalog: jest.fn() }));

const load = jest.mocked(loadCatalog);

describe('a catalogue that fails to load', () => {
  it('leaves the first paint in English and the saved choice alone, then loads on a retry', async () => {
    await AsyncStorage.setItem(LOCALE_KEY, 'sq');
    load.mockRejectedValueOnce(new Error('chunk'));
    await expect(initLocale()).resolves.toBe('en');
    expect(t('common.close')).toBe(en['common.close']);
    expect(await AsyncStorage.getItem(LOCALE_KEY)).toBe('sq');

    load.mockResolvedValueOnce(sq);
    await setLocale('sq');
    expect(getLocale()).toBe('sq');
    expect(t('common.close')).toBe(sq['common.close']);

    load.mockRejectedValueOnce(new Error('chunk'));
    await setLocale('it');
    expect(getLocale()).toBe('sq');
    expect(t('common.close')).toBe(sq['common.close']);
    expect(await AsyncStorage.getItem(LOCALE_KEY)).toBe('sq');
  });
});
