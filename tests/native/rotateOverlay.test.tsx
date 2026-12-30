// tests/native/rotateOverlay.test.tsx — the portrait cover is the one screen a
// player meets while holding the device the wrong way, so what it announces is
// all a screen reader has. It carries a picture and two lines of text, which is
// three nodes unless each is hidden behind the one label that names the cover.
import { afterEach, beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { Platform } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';

import { RotateOverlay } from '@/components/table/rotateOverlay';
import { DEFAULT_CARD_BACK, setCosmetics, TABLE_FELT_IDS } from '@/lib/cosmetics';
import { Motion, TablePlain } from '@/lib/theme';
import { en as locale } from '@/locales/en';

const ANNOUNCEMENT = `${locale['gameTable.rotateTitle']}. ${locale['gameTable.rotateBody']}`;

describe('the portrait cover', () => {
  it('announces itself as one node', async () => {
    const view = await render(<RotateOverlay up />);
    expect(
      view.queryAllByLabelText(ANNOUNCEMENT, { includeHiddenElements: false })
    ).toHaveLength(1);
  });

  it('does not repeat its own words as separate nodes', async () => {
    const view = await render(<RotateOverlay up />);
    for (const line of [locale['gameTable.rotateTitle'], locale['gameTable.rotateBody']]) {
      expect(view.queryAllByText(line, { includeHiddenElements: false })).toHaveLength(0);
    }
  });

  it('draws the one sentence that says what to do', async () => {
    const view = await render(<RotateOverlay up />);
    expect(view.queryAllByText(locale['gameTable.rotateTitle'], { includeHiddenElements: true })).toHaveLength(1);
    expect(view.queryAllByText(locale['gameTable.rotateBody'], { includeHiddenElements: true })).toHaveLength(0);
  });
});

(Platform.OS === 'ios' ? it : it.skip)('asks for a wider window on an iPad, where one can be made narrow', async () => {
  jest.spyOn(Platform as { isPad: boolean }, 'isPad', 'get').mockReturnValue(true);
  const view = await render(<RotateOverlay up />);
  expect(view.queryAllByText(locale['gameTable.widenTitle'], { includeHiddenElements: true })).toHaveLength(1);
  jest.restoreAllMocks();
});

it.each(TABLE_FELT_IDS)('the cover draws the %s table to a player who chose it', async (felt) => {
  setCosmetics(DEFAULT_CARD_BACK, felt);
  const view = await render(<RotateOverlay up />);
  expect(view.getByTestId(`mini-table-${felt}`, { includeHiddenElements: true })).toHaveStyle({ backgroundColor: TablePlain[felt].cloth });
  await view.unmount();
  setCosmetics(DEFAULT_CARD_BACK, null);
});

describe('the cover once the window has turned', () => {
  beforeEach(() => void jest.useFakeTimers());
  afterEach(() => void jest.useRealTimers());

  it('stops speaking and blocking at once, and is gone when its fade is', async () => {
    const view = await render(<RotateOverlay up />);
    await view.rerender(<RotateOverlay up={false} />);
    expect(view.queryAllByLabelText(ANNOUNCEMENT, { includeHiddenElements: true })).toHaveLength(0);
    expect(view.queryByTestId('rotate-overlay')).toBeNull();
    expect(view.toJSON()).toHaveStyle({ pointerEvents: 'none' });
    await act(async () => jest.advanceTimersByTime(2 * Motion.duration.travel));
    expect(view.toJSON()).toBeNull();
  });

  it('is never drawn for a table entered sideways', async () => {
    const view = await render(<RotateOverlay up={false} />);
    expect(view.toJSON()).toBeNull();
  });
});

describe('what a browser player is told', () => {
  const os = Platform.OS;
  const real = { window: globalThis.window, document: globalThis.document };
  const navigatorOf = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const requestFullscreen = jest.fn<() => Promise<void>>();
  const browser = ({ touch, canLock }: { touch: boolean; canLock: boolean }) => {
    Platform.OS = 'web';
    Object.assign(globalThis, {
      window: { matchMedia: () => ({ matches: touch, addEventListener: () => {}, removeEventListener: () => {} }), screen: { orientation: canLock ? { lock: () => {} } : {} } },
      document: { fullscreenEnabled: canLock, fullscreenElement: null, documentElement: { requestFullscreen } },
    });
  };
  const says = (view: Awaited<ReturnType<typeof render>>, key: keyof typeof locale) =>
    view.queryAllByText(locale[key], { includeHiddenElements: true }).length > 0;

  beforeEach(() => {
    requestFullscreen.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    Platform.OS = os;
    Object.assign(globalThis, real);
    if (navigatorOf) Object.defineProperty(globalThis, 'navigator', navigatorOf);
    jest.restoreAllMocks();
  });

  it('offers to turn the screen where the browser may', async () => {
    browser({ touch: true, canLock: true });
    const lock = jest.spyOn(ScreenOrientation, 'lockAsync').mockResolvedValue(undefined);
    const view = await render(<RotateOverlay up />);
    await fireEvent.press(view.getByTestId('turn-screen'));
    expect(requestFullscreen).toHaveBeenCalled();
    expect(lock).toHaveBeenCalledWith(ScreenOrientation.OrientationLock.LANDSCAPE);
  });

  it('falls back to the rotation lock hint when the browser refuses', async () => {
    browser({ touch: true, canLock: true });
    requestFullscreen.mockRejectedValue(new Error('refused'));
    const view = await render(<RotateOverlay up />);
    await fireEvent.press(view.getByTestId('turn-screen'));
    expect(view.queryByTestId('turn-screen')).toBeNull();
    expect(says(view, 'gameTable.rotateUnlockBody')).toBe(true);
  });

  it('names the rotation lock where no page can turn the screen', async () => {
    browser({ touch: true, canLock: false });
    const view = await render(<RotateOverlay up />);
    expect(view.queryByTestId('turn-screen')).toBeNull();
    expect(says(view, 'gameTable.rotateUnlockBody')).toBe(true);
  });

  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  it.each([
    ['Safari in a tab', `${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`, false, true],
    ['the page already on the Home Screen', `${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`, true, false],
    ['Chrome on an iPhone', `${IPHONE} CriOS/138.0.7204.53 Mobile/15E148 Safari/604.1`, false, false],
    ['Edge on an iPhone', `${IPHONE} Version/18.0 EdgiOS/138.0.3351.65 Mobile/15E148 Safari/604.1`, false, false],
    ['a page inside another app', `${IPHONE} Mobile/15E148`, false, false],
  ])('speaks of the Home Screen to %s only where it helps', async (_who, userAgent, standalone, told) => {
    browser({ touch: true, canLock: false });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent, standalone } });
    const view = await render(<RotateOverlay up />);
    expect(says(view, 'gameTable.addToHomeScreen')).toBe(told);
    expect(view.queryAllByLabelText(locale['gameTable.addToHomeScreen'], { exact: false, includeHiddenElements: false })).toHaveLength(told ? 1 : 0);
  });

  it('asks a mouse for a wider window', async () => {
    browser({ touch: false, canLock: true });
    const view = await render(<RotateOverlay up />);
    expect(view.queryByTestId('turn-screen')).toBeNull();
    expect(says(view, 'gameTable.widenTitle')).toBe(true);
  });
});
