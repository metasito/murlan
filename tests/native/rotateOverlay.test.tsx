// tests/native/rotateOverlay.test.tsx — the portrait cover is the one screen a
// player meets while holding the device the wrong way, so what it announces is
// all a screen reader has. It carries a picture and two lines of text, which is
// three nodes unless each is hidden behind the one label that names the cover.
import { afterEach, beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, render } from '@testing-library/react-native';
import { Platform } from 'react-native';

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

it('asks a desktop window to be made wider, and says so as one node', async () => {
  const os = Platform.OS;
  Platform.OS = 'web';
  try {
    const view = await render(<RotateOverlay up />);
    expect(view.queryAllByText(locale['gameTable.widenTitle'], { includeHiddenElements: true })).toHaveLength(1);
    expect(view.queryAllByLabelText(`${locale['gameTable.widenTitle']}. ${locale['gameTable.rotateBody']}`)).toHaveLength(1);
  } finally {
    Platform.OS = os;
  }
});
