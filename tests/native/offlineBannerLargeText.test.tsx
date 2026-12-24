// tests/native/offlineBannerLargeText.test.tsx — the offline notice off the table: the slab every notice
// is, ivory words that grow with the player's letters and wrap rather than being cut, at Layer.alert;
// on the table the turn pill carries it instead.
import { describe, it, expect, beforeEach } from '@jest/globals';
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { OfflineBanner, useConnectionClaim } from '@/components/OfflineBanner';
import { Enamel, Layer } from '@/lib/theme';
import { setConnectivity, setMotion } from './harness/env';

const METRICS = { frame: { x: 0, y: 0, width: 874, height: 402 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const hidden = { includeHiddenElements: true };
const Table = () => {
  useConnectionClaim(true);
  return null;
};

beforeEach(() => setMotion('on'));

describe('the offline notice', () => {
  it('is ivory on the slab every notice is, never held back in size, at Layer.alert', async () => {
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <OfflineBanner over="page" />
      </SafeAreaProvider>,
    );
    await setConnectivity(false);
    const text = screen.getByTestId('offline-banner-text', hidden);
    const ink = StyleSheet.flatten(text.props.style);
    expect(ink.color).toBe(Enamel.slab.ink);
    expect(text.props.maxFontSizeMultiplier).toBeUndefined();
    expect(text.props.numberOfLines).toBeGreaterThan(1);
    screen.getByTestId('notice-offline', hidden);
    const banner = screen.getByTestId('offline-banner', hidden);
    expect(StyleSheet.flatten(banner.props.style).zIndex).toBe(Layer.alert);
    expect(banner.props.accessibilityRole).toBe('alert');
    expect(banner.props.accessibilityLiveRegion).toBe('assertive');
    await r.unmount();
  });

  it('flags offline only on isConnected === false', async () => {
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <OfflineBanner over="page" />
      </SafeAreaProvider>,
    );
    const live = () => screen.getByTestId('offline-banner', hidden).props.accessibilityLiveRegion;
    await setConnectivity(null);
    expect(live()).toBe('none');
    await setConnectivity(false);
    expect(live()).toBe('assertive');
    await r.unmount();
  });

  it('yields to a table on screen, except the instance drawn over one', async () => {
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <Table />
        <OfflineBanner over="page" />
        <OfflineBanner over="tabbed" overTable />
      </SafeAreaProvider>,
    );
    await setConnectivity(false);
    const regions = screen.getAllByTestId('offline-banner', hidden).map((b) => b.props.accessibilityLiveRegion);
    expect(regions).toEqual(['none', 'assertive']);
    await r.unmount();
  });
});
