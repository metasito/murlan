// The language a web page is still downloading: what stands on screen meanwhile, and when the download fails.
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import React from 'react';
import { Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen } from '@testing-library/react-native';
import { LOCALE_KEY } from '@/lib/storageKeys';
import { it as italian } from '@/locales/it';
import { sq as albanian } from '@/locales/sq';

type Asked = { arrive: () => void; fail: () => void };
const mockAsked: Partial<Record<'it' | 'sq', Asked>> = {};
/** The download still coming, as catalogs.web.ts keeps it: asking again is the same ask. */
const mockComing: Partial<Record<'it' | 'sq', Promise<void>>> = {};
const WORDS = { it: italian, sq: albanian };

jest.mock('@/shared/catalogs', () => {
  const { en } = jest.requireActual<typeof import('@/locales/en')>('@/locales/en');
  const catalogs: Record<string, unknown> = { en };
  return {
    catalogs,
    loadCatalog: (locale: 'it' | 'sq') => {
      if (catalogs[locale] || (locale as string) === 'en') return null;
      return (mockComing[locale] ??= new Promise<void>((resolve, reject) => {
        mockAsked[locale] = {
          arrive: () => {
            catalogs[locale] = mockWords()[locale];
            resolve();
          },
          fail: () => {
            delete mockComing[locale];
            reject(new Error('no line'));
          },
        };
      }));
    },
  };
});
const mockWords = () => WORDS;

const open = async () => {
  let i18n!: typeof import('@/lib/i18n');
  jest.isolateModules(() => {
    // One React and one storage on both sides of the fresh module.
    jest.doMock('react', () => React);
    jest.doMock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: AsyncStorage }));
    i18n = require('@/lib/i18n');
  });
  function Word() {
    const { t, locale } = i18n.useTranslation();
    return <Text>{`${locale}:${t('common.save')}`}</Text>;
  }
  await render(<Word />);
  return i18n;
};

beforeEach(async () => {
  jest.useFakeTimers();
  delete mockAsked.it;
  delete mockAsked.sq;
  delete mockComing.it;
  delete mockComing.sq;
  await AsyncStorage.clear();
});
afterEach(() => {
  jest.useRealTimers();
  delete (globalThis as { localStorage?: unknown }).localStorage;
  delete (globalThis as { document?: unknown }).document;
});

/** The web page around the app: AsyncStorage's own store, read synchronously, and the page's language. */
const onWeb = (saved: string | null) => {
  const page = { documentElement: { lang: 'en' } };
  (globalThis as { document?: unknown }).document = page;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string) => (key === LOCALE_KEY ? saved : null),
  };
  return page;
};

const started = async (i18n: typeof import('@/lib/i18n'), saved: string) => {
  await AsyncStorage.setItem(LOCALE_KEY, saved);
  let ready = false;
  await act(async () => void i18n.initLocale().then(() => (ready = true)));
  return () => ready;
};

test('a new language replaces the old one whole, once its words are here', async () => {
  const i18n = await open();
  await act(async () => void i18n.setLocale('it'));
  expect(mockAsked.it).toBeDefined();
  expect(screen.getByText('en:Save')).toBeTruthy();
  expect(await AsyncStorage.getItem(LOCALE_KEY)).toBeNull();
  await act(async () => mockAsked.it!.arrive());
  expect(screen.getByText('it:Salva')).toBeTruthy();
  expect(await AsyncStorage.getItem(LOCALE_KEY)).toBe('it');
});

test('a language that cannot be fetched is refused, and the old one stays', async () => {
  const i18n = await open();
  let refused: unknown;
  await act(async () => void i18n.setLocale('it').catch((error: unknown) => (refused = error)));
  await act(async () => mockAsked.it!.fail());
  expect(refused).toBeInstanceOf(Error);
  expect(screen.getByText('en:Save')).toBeTruthy();
  expect(await AsyncStorage.getItem(LOCALE_KEY)).toBeNull();
});

test('of two chosen in a row the last wins, whichever arrives first', async () => {
  const i18n = await open();
  await act(async () => void i18n.setLocale('it'));
  await act(async () => void i18n.setLocale('sq'));
  await act(async () => mockAsked.sq!.arrive());
  await act(async () => mockAsked.it!.arrive());
  expect(i18n.getLocale()).toBe('sq');
  expect(await AsyncStorage.getItem(LOCALE_KEY)).toBe('sq');
});

test('a superseded choice that fails says nothing', async () => {
  const i18n = await open();
  let refused: unknown;
  await act(async () => void i18n.setLocale('it').catch((error: unknown) => (refused = error)));
  await act(async () => void i18n.setLocale('sq'));
  await act(async () => mockAsked.sq!.arrive());
  await act(async () => mockAsked.it!.fail());
  expect(refused).toBeUndefined();
  expect(i18n.getLocale()).toBe('sq');
  expect(await AsyncStorage.getItem(LOCALE_KEY)).toBe('sq');
});

test('choosing a language again after another, its failure refuses the last choice and falls back to the one between', async () => {
  const i18n = await open();
  const refusals: unknown[] = [];
  await act(async () => void i18n.setLocale('it').catch((error: unknown) => refusals.push(error)));
  await act(async () => void i18n.setLocale('sq'));
  await act(async () => void i18n.setLocale('it').catch((error: unknown) => refusals.push(error)));
  await act(async () => mockAsked.sq!.arrive());
  await act(async () => mockAsked.it!.fail());
  // Only the last choice is refused: the first Italian ask was replaced twice over.
  expect(refusals).toHaveLength(1);
  expect(refusals[0]).toBeInstanceOf(Error);
  expect(i18n.getLocale()).toBe('sq');
});

test('choosing the same language twice while it downloads asks once, and a failure leaves the old language standing', async () => {
  const i18n = await open();
  const refusals: unknown[] = [];
  await act(async () => void i18n.setLocale('it').catch((error: unknown) => refusals.push(error)));
  await act(async () => void i18n.setLocale('it').catch((error: unknown) => refusals.push(error)));
  await act(async () => mockAsked.it!.fail());
  expect(refusals).toHaveLength(2);
  await act(async () => jest.advanceTimersByTime(70_000));
  expect(screen.getByText('en:Save')).toBeTruthy();
  expect(await AsyncStorage.getItem(LOCALE_KEY)).toBeNull();
});

test('the first screen waits for the saved language', async () => {
  const i18n = await open();
  const ready = await started(i18n, 'it');
  await act(async () => jest.advanceTimersByTime(799));
  expect(ready()).toBe(false);
  await act(async () => mockAsked.it!.arrive());
  expect(ready()).toBe(true);
  expect(screen.getByText('it:Salva')).toBeTruthy();
});

test('past 800ms it opens in English and turns when the words come, after a failure too', async () => {
  const i18n = await open();
  const ready = await started(i18n, 'sq');
  await act(async () => mockAsked.sq!.fail());
  await act(async () => jest.advanceTimersByTime(800));
  expect(ready()).toBe(true);
  expect(screen.getByText('en:Save')).toBeTruthy();
  expect(await AsyncStorage.getItem(LOCALE_KEY)).toBe('sq');
  await act(async () => jest.advanceTimersByTime(200));
  await act(async () => mockAsked.sq!.arrive());
  expect(i18n.getLocale()).toBe('sq');
  expect(screen.getByText('sq:Ruaj')).toBeTruthy();
});

test('a stalled download opens in English at 800ms, announced as English, and swaps whole when it lands', async () => {
  const page = onWeb('sq');
  const i18n = await open();
  let ready = false;
  await act(async () => void i18n.initLocale().then(() => (ready = true)));
  await act(async () => jest.advanceTimersByTime(799));
  expect(ready).toBe(false);
  await act(async () => jest.advanceTimersByTime(1));
  expect(ready).toBe(true);
  expect(screen.getByText('en:Save')).toBeTruthy();
  expect(page.documentElement.lang).toBe('en');
  await act(async () => mockAsked.sq!.arrive());
  expect(screen.getByText('sq:Ruaj')).toBeTruthy();
  expect(page.documentElement.lang).toBe('sq');
});

test('on web the saved language is asked for at once, without waiting on storage', async () => {
  onWeb('it');
  const getItem = AsyncStorage.getItem;
  AsyncStorage.getItem = () => new Promise(() => {});
  try {
    const i18n = await open();
    let ready = false;
    await act(async () => void i18n.initLocale().then(() => (ready = true)));
    expect(mockAsked.it).toBeDefined();
    expect(ready).toBe(false);
    await act(async () => mockAsked.it!.arrive());
    expect(ready).toBe(true);
    expect(screen.getByText('it:Salva')).toBeTruthy();
  } finally {
    AsyncStorage.getItem = getItem;
  }
});

test.each(['throws', 'holds no language'])('a web store that %s leaves the saved language to storage', async (store) => {
  onWeb('fr');
  if (store === 'throws') {
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
    };
  }
  const i18n = await open();
  const ready = await started(i18n, 'it');
  expect(mockAsked.it).toBeDefined();
  await act(async () => mockAsked.it!.arrive());
  expect(ready()).toBe(true);
  expect(screen.getByText('it:Salva')).toBeTruthy();
});

test.each(['before', 'after'])('a failed choice leaves the saved language to come, arrived %s the failure', async (when) => {
  const i18n = await open();
  await started(i18n, 'it');
  await act(async () => jest.advanceTimersByTime(800));
  await act(async () => void i18n.setLocale('sq').catch(() => {}));
  if (when === 'before') await act(async () => mockAsked.it!.arrive());
  expect(screen.getByText('en:Save')).toBeTruthy();
  await act(async () => mockAsked.sq!.fail());
  if (when === 'after') await act(async () => mockAsked.it!.arrive());
  expect(screen.getByText('it:Salva')).toBeTruthy();
  expect(await AsyncStorage.getItem(LOCALE_KEY)).toBe('it');
});

test('a player who chooses English while it is on its way keeps English', async () => {
  const i18n = await open();
  await started(i18n, 'it');
  await act(async () => jest.advanceTimersByTime(800));
  await act(async () => i18n.setLocale('en'));
  await act(async () => mockAsked.it!.arrive());
  expect(screen.getByText('en:Save')).toBeTruthy();
  expect(await AsyncStorage.getItem(LOCALE_KEY)).toBe('en');
});
