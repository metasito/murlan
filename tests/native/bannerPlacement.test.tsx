// tests/native/bannerPlacement.test.tsx — the notification banner floats, and does not sit on top of
// the game table's HUD, a room's or a page's way back, or home's logo.
//
// It is a sibling of the whole navigator, over every screen, and moves none of them.
import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const LANDSCAPE = { width: 844, height: 390, scale: 2, fontScale: 1 };
const PORTRAIT = { width: 390, height: 844, scale: 2, fontScale: 1 };

import Animated from 'react-native-reanimated';
import { useNamePlace } from '@/components/bannerPlace';
import { brandPlace, homeLayout } from '@/components/homeCardField';
import NotificationBanner, { type NotificationData } from '@/components/NotificationBanner';
import { stageChrome } from '@/components/rooms/stageChrome';
import { CHIP_H } from '@/components/seatLayout';
import { tableScale } from '@/components/cardFaceModel';
import { t } from '@/lib/i18n';
import { TOUCH_TARGET_MIN } from '@/lib/theme';
import { getAnimatedStyle } from './harness/animatedStyle';
import { setWindow } from './harness/env';

const INSETS = { top: 24, left: 47, right: 34, bottom: 0 };
const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: INSETS };
const topPad = INSETS.top;
const SCALE = tableScale(LANDSCAPE);

const noop = () => {};

// No payload: the placement is computed from the viewport alone, and a live
// notification would leave its own 4.5s dwell timer running past the test.
const banner = (
  <SafeAreaProvider initialMetrics={METRICS}>
    <NotificationBanner over="table" notification={null} onDismiss={noop} />
  </SafeAreaProvider>
);

// Geometry, not reachability: with nothing to announce the banner is out of the
// accessibility tree, which is where the default query looks.
const HIDDEN = { includeHiddenElements: true };

const bannerTop = () =>
  StyleSheet.flatten(screen.getByTestId('notification-banner', HIDDEN).props.style).top as number;

describe('the notification banner', () => {
  it('starts below the HUD chips the game table draws, in landscape', async () => {
    await setWindow(LANDSCAPE);
    const r = await render(banner);

    expect(bannerTop()).toBeGreaterThanOrEqual(topPad + CHIP_H(SCALE));

    await r.unmount();
  });

  it('keeps its portrait placement, where there is no table under it', async () => {
    await setWindow(PORTRAIT);
    const r = await render(banner);

    expect(bannerTop()).toBeLessThan(topPad + CHIP_H(SCALE));

    await r.unmount();
  });

  // Everything a page shows begins under that row, so nothing it says or offers is covered; a page's or a room's name is
  // read on, small, over the notice, and home's logo is gone for as long.
  it.each([
    ['a page', 844, 390],
    ['a page', 568, 320],
    ['a page', 390, 844],
    ['a room', 844, 390],
    ['a room', 568, 320],
    ['a room', 390, 844],
    ['home', 844, 390],
    ['home', 390, 844],
  ] as const)('stands at the name of %s, %s by %s, and the name gives way to it', async (what, width, height) => {
    const window = { width, height };
    const insets = { top: 0, left: 0, right: 0, bottom: 0 };
    await setWindow({ ...window, scale: 2, fontScale: 1 });
    const { back, title } = stageChrome(window, insets);
    const place = what === 'home'
      ? brandPlace(homeLayout(window, insets), width, insets)
      : { left: title.x, width: title.w, middle: back.y + back.h / 2, size: title.size };
    const Name = () => <Animated.View testID="name" style={useNamePlace(true, place)} />;
    const at = (notification: NotificationData | null) => (
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, ...window }, insets }}>
        <Name />
        <NotificationBanner over="name" notification={notification} onDismiss={noop} />
      </SafeAreaProvider>
    );
    const drawn = () => getAnimatedStyle(screen.getByTestId('name', HIDDEN)) as { opacity?: number; transform?: [{ translateY: number }, { scaleX: number }, object] };
    const seen = () => drawn().opacity ?? drawn().transform![1].scaleX;
    const r = await render(at(null));
    await waitFor(() => expect(seen()).toBe(1));
    const box = StyleSheet.flatten(screen.getByTestId('notification-banner', HIDDEN).props.style) as { left: number; top: number; width: number; minHeight: number };
    expect([box.left, box.width]).toEqual([place.left, place.width]);
    if (what === 'home') expect(box.top + box.minHeight / 2).toBeCloseTo(Math.max(place.middle, box.top + TOUCH_TARGET_MIN / 2));
    else expect(box.left).toBeGreaterThanOrEqual(back.x + back.w);
    expect(box.left + box.width).toBeLessThanOrEqual(width);

    await r.rerender(at({ type: 'game_info', title: 'Segnalazione inviata', message: 'Grazie' }));
    if (what === 'home') await waitFor(() => expect(seen()).toBe(0));
    else {
      const small = 13 * Math.max(1, stageChrome(window, insets).k);
      await waitFor(() => expect(seen() * title.size).toBeCloseTo(small));
      expect(place.middle + drawn().transform![0].translateY + small / 2).toBeLessThanOrEqual(box.top);
    }
    await r.unmount();
  });

  it('stands beside a name that leaves it room, and the name stays', async () => {
    await setWindow(LANDSCAPE);
    const place = { left: 120, width: 640, middle: 40, taken: 200 };
    const Name = () => <Animated.View testID="name" style={useNamePlace(true, place)} />;
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <Name />
        <NotificationBanner over="name" notification={{ type: 'done', title: 'Segnalazione inviata', message: 'Grazie' }} onDismiss={noop} />
      </SafeAreaProvider>
    );
    const box = StyleSheet.flatten(screen.getByTestId('notification-banner', HIDDEN).props.style) as { left: number; width: number };
    await waitFor(() => expect(box.left).toBeGreaterThan(place.left + place.taken));
    expect(box.left + box.width).toBe(place.left + place.width);
    expect((getAnimatedStyle(screen.getByTestId('name', HIDDEN)) as { opacity: number }).opacity).toBe(1);
    await r.unmount();
  });

  it('is rendered with no notification to show', async () => {
    // CLAUDE.md: always mounted, never returns null — the fix moves it, it does
    // not gate it.
    await setWindow(LANDSCAPE);
    const r = await render(banner);

    expect(screen.getByTestId('notification-banner', HIDDEN)).toBeTruthy();

    await r.unmount();
  });

  // Always mounted means its close button is in the accessibility tree for the
  // whole session, announced and tabbable over a banner nobody can see.
  // `pointerEvents: "none"` answers for the pointer and for nothing else.
  it('offers no control while there is nothing to announce', async () => {
    await setWindow(LANDSCAPE);
    const r = await render(banner);

    expect(screen.queryAllByRole('button', { includeHiddenElements: false })).toHaveLength(0);

    await r.unmount();
  });

  it('gives the control back with the notification', async () => {
    await setWindow(LANDSCAPE);
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <NotificationBanner over="table"
          notification={{ type: 'game_info', title: 'Tocca a te', message: 'Gioca una carta' }}
          onDismiss={noop}
        />
      </SafeAreaProvider>
    );

    expect(screen.queryAllByRole('button', { includeHiddenElements: false })).toHaveLength(1);

    await r.unmount();
  });

  it('that stays until it is pressed goes at its cross without taking the player where its words would', async () => {
    await setWindow(LANDSCAPE);
    const onPress = jest.fn();
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <NotificationBanner over="name" notification={{ type: 'friend_request', title: 'Richiesta', message: 'Da Teuta', sticky: true, onPress }} onDismiss={noop} />
      </SafeAreaProvider>
    );
    await fireEvent.press(screen.getByRole('button', { name: t('notificationBanner.closeA11yLabel') }));
    expect(onPress).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Richiesta. Da Teuta' }));
    expect(onPress).toHaveBeenCalledTimes(1);

    await r.unmount();
  });
});
