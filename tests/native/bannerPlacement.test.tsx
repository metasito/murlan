// tests/native/bannerPlacement.test.tsx — the notification banner floats, and does not sit on top of
// the game table's HUD, a room's or a page's way back, or home's logo.
//
// It is a sibling of the whole navigator, over every screen, and moves none of them.
import { describe, it, expect } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const LANDSCAPE = { width: 844, height: 390, scale: 2, fontScale: 1 };
const PORTRAIT = { width: 390, height: 844, scale: 2, fontScale: 1 };

import { bannerOver, type BannerOver } from '@/components/bannerPlace';
import { homeLayout } from '@/components/homeCardField';
import NotificationBanner from '@/components/NotificationBanner';
import { pageSides } from '@/components/pageFrame';
import { stageChrome } from '@/components/rooms/stageChrome';
import { CHIP_H } from '@/components/seatLayout';
import { tableScale } from '@/components/cardFaceModel';
import { TOUCH_TARGET_MIN } from '@/lib/theme';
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

  it.each([
    [844, 390],
    [667, 375],
    [568, 320],
    [390, 844],
    [320, 568],
  ])('leaves the way back and home\'s logo alone at %s by %s, inside the window', async (width, height) => {
    const window = { width, height };
    const insets = { top: 0, left: 0, right: 0, bottom: 0 };
    await setWindow({ ...window, scale: 2, fontScale: 1 });
    const place = async (over: BannerOver) => {
      const r = await render(
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, ...window }, insets }}>
          <NotificationBanner notification={null} onDismiss={noop} over={over} />
        </SafeAreaProvider>
      );
      const { left, top, width: w } = StyleSheet.flatten(screen.getByTestId('notification-banner', HIDDEN).props.style) as { left: number; top: number; width: number };
      await r.unmount();
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + w).toBeLessThanOrEqual(width);
      return { left, top };
    };
    const { back } = stageChrome(window, insets);
    // Beside the way back, and lying down beside the title too.
    const [room, page] = [await place('room'), await place('page')];
    if (width > height) {
      expect(room.left).toBeGreaterThan(back.x + back.w);
      expect(page.left).toBeGreaterThan(pageSides(true, insets).left + TOUCH_TARGET_MIN);
    } else {
      expect(room.left).toBeGreaterThan(back.x + back.w);
      expect(page.left).toBeGreaterThan(pageSides(false, insets).left + TOUCH_TARGET_MIN);
    }
    const home = await place('home');
    const { logo } = homeLayout(window, insets);
    if (width > height) expect(home.left).toBeGreaterThan(logo.x + logo.w);
    else expect(home.top).toBeGreaterThan(logo.y + logo.h);
  });

  it('knows a screen by its route', () => {
    expect(bannerOver('/', [])).toBe('home');
    expect(bannerOver('/', ['(online)'])).toBe('room');
    expect(bannerOver('/room', ['(online)', 'room'])).toBe('room');
    expect(bannerOver('/lobby', ['lobby'])).toBe('room');
    expect(bannerOver('/friends', ['friends'])).toBe('tabbed');
    expect(bannerOver('/history', ['history'])).toBe('page');
    expect(bannerOver('/auth', ['auth'])).toBe('tabbed');
    expect(bannerOver('/leaderboard', ['(online)', 'leaderboard'])).toBe('tabbedLying');
    expect(bannerOver('/game', ['(online)', 'game'])).toBe('table');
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

    // Two, because the banner offers two things: pressing the body runs the
    // notification's own action, and the close button dismisses without it.
    expect(screen.queryAllByRole('button', { includeHiddenElements: false })).toHaveLength(2);

    await r.unmount();
  });
});
