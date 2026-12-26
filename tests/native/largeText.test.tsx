// tests/native/largeText.test.tsx — text the player has set large: what has a place for everything
// scrolls instead of cutting it, and a choice's words grow as far as its option holds them.
import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useRouter: () => ({ push: jest.fn() }),
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
}));

jest.mock('@/components/SettingsModal', () => ({ SettingsModal: () => null }));

import { MenuLayout } from '@/components/MenuLayout';
import { ScreenHeader } from '@/components/ScreenHeader';
import { EmailInput, FormField } from '@/components/FormField';
import { Statistics } from '@/components/profile/Statistics';
import { Track } from '@/components/parts/Track';
import HomeScreen from '@/app/index';
import { renderApp } from './harness/renderApp';
import { setWindow } from './harness/env';

const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const PHONE = { width: 844, height: 390 };

describe('home', () => {
  it.each([[1, false], [1.2, false], [2, true]] as const)('at %s times the size scrolls: %s', async (fontScale, scrolls) => {
    await setWindow({ ...PHONE, fontScale });
    const view = await renderApp(<HomeScreen />);
    expect(screen.queryByTestId('tall-room') !== null).toBe(scrolls);
    expect(screen.queryByTestId('home-links-tall') !== null).toBe(scrolls);
    await view.unmount();
  });
});

describe('a page with one large thing beside its slab', () => {
  const page = () => render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <MenuLayout header={<ScreenHeader title="Title" />} aside={() => <Text>the thing</Text>} scrollTestID="page"><Text>the rest</Text></MenuLayout>
    </SafeAreaProvider>
  );
  const has = (words: string) => {
    const scroller = screen.getByTestId('page');
    for (let node = screen.getByText(words).parent; node; node = node.parent) if (node === scroller) return true;
    return false;
  };

  it('scrolls the slab alone until text outgrows it, and then the whole page', async () => {
    await setWindow({ ...PHONE, fontScale: 1 });
    const view = await page();
    expect([has('the thing'), has('the rest')]).toEqual([false, true]);
    await setWindow({ ...PHONE, fontScale: 2 });
    expect([has('the thing'), has('the rest')]).toEqual([true, true]);
    expect(has('Title')).toBe(false);
    await view.unmount();
  });
});

describe('a choice', () => {
  const LABELS = ['Match', 'Quick match', 'Smazzata singola'];
  const drawn = (label: string, fontScale: number) => StyleSheet.flatten(screen.getByText(label, { includeHiddenElements: true }).props.style).fontSize * fontScale;

  it('sets its words as large as its options hold them, and no word wider than its option', async () => {
    await setWindow({ ...PHONE, fontScale: 1 });
    const view = await render(<Track options={LABELS.map((label) => ({ value: label, label }))} value={LABELS[0]} onChange={() => {}} width={330} />);
    const usual = drawn('Smazzata singola', 1);
    await setWindow({ ...PHONE, fontScale: 2 });
    const large = drawn('Smazzata singola', 2);
    expect(large).toBeGreaterThanOrEqual(usual);
    const option = StyleSheet.flatten(screen.getAllByRole('radio')[2].props.style).width as number;
    expect(large * 'Smazzata'.length * 0.5).toBeLessThan(option);
    await view.unmount();
  });
});

describe('a field', () => {
  const ADDRESS = 'a.long.address@example.test';
  const styleOf = (id: string) => StyleSheet.flatten(screen.getByTestId(id, { includeHiddenElements: true }).props.style);

  it.each([1, 1.3, 2])('at %s times the size keeps its label over what is typed, and both inside it', async (fontScale) => {
    await setWindow({ ...PHONE, fontScale });
    const view = await render(<FormField label="Email" icon="mail-outline"><EmailInput testID="address" value={ADDRESS} onChangeText={() => {}} /></FormField>);
    const label = StyleSheet.flatten(screen.getByText('Email', { includeHiddenElements: true }).props.style);
    const under = (styleOf('field-label').top as number) + label.lineHeight * fontScale;
    const { paddingTop } = styleOf('address');
    // The label's own line leaves this much under its letters.
    expect(paddingTop).toBeGreaterThanOrEqual(under - 4);
    expect(paddingTop + styleOf('address').fontSize * fontScale * 1.2).toBeLessThanOrEqual(styleOf('field-row').minHeight);
    await view.unmount();
  });

  it('shows the end of an address that larger text no longer fits', async () => {
    await setWindow({ ...PHONE, fontScale: 1 });
    const view = await render(<FormField label="Email" icon="mail-outline"><EmailInput testID="address" value={ADDRESS} onChangeText={() => {}} /></FormField>);
    await fireEvent(screen.getByTestId('address'), 'layout', { nativeEvent: { layout: { width: 320, height: 52, x: 0, y: 0 } } });
    expect(screen.queryByText(ADDRESS, { includeHiddenElements: true })).toBeNull();
    await setWindow({ ...PHONE, fontScale: 2 });
    expect(screen.getByText(ADDRESS, { includeHiddenElements: true })).toBeTruthy();
    await view.unmount();
  });
});

describe('the places a player ended in', () => {
  it('have a column as wide as their words', async () => {
    const page = { lying: true, h: 288, across: 752 } as React.ComponentProps<typeof Statistics>['page'];
    const stats = { roundsPlayed: 1, roundsWon: 1, currentStreak: 1, bestStreak: 1 } as React.ComponentProps<typeof Statistics>['stats'];
    const history = [{ id: 'a', placement: 1, playerCount: 4 }] as React.ComponentProps<typeof Statistics>['history'];
    const width = async (fontScale: number) => {
      await setWindow({ ...PHONE, fontScale });
      return StyleSheet.flatten(screen.getByText('1st', { includeHiddenElements: true }).props.style).width as number;
    };
    const view = await render(<Statistics page={page} stats={stats} history={history} />);
    const usual = await width(1);
    expect(await width(2)).toBe(2 * usual);
    await view.unmount();
  });
});
