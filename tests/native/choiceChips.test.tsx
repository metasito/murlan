import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { render, fireEvent } from '@testing-library/react-native';

import { ChoiceChips } from '@/components/ChoiceChips';
import { FontSize, Spacing, TABLE_FONT_SCALE_MAX, TOUCH_TARGET_MIN } from '@/lib/theme';

const CHOICES = [
  { value: 'match', label: 'MATCH', detail: 'first to 100' },
  { value: 'single', label: 'SINGLE', detail: 'one round' },
];

describe('ChoiceChips', () => {
  it('exposes one accessible node per chip, carrying its selected state', async () => {
    const view = await render(
      <ChoiceChips choices={CHOICES} value="match" onChange={() => {}} weight="title" />
    );
    const chips = view.getAllByRole('radio');
    expect(chips).toHaveLength(2);
    expect(chips[0].props.accessibilityState.selected).toBe(true);
    expect(chips[1].props.accessibilityState.selected).toBe(false);
    // The words are the chip's own name, so they must not be reachable twice.
    expect(view.getByText('MATCH', { includeHiddenElements: true }).props.accessibilityElementsHidden).toBe(true);
    expect(view.getByText('first to 100', { includeHiddenElements: true }).props.accessibilityElementsHidden).toBe(true);
    await view.unmount();
  });

  it('reports the value pressed', async () => {
    const onChange = jest.fn();
    const view = await render(
      <ChoiceChips choices={CHOICES} value="match" onChange={onChange} />
    );
    await fireEvent.press(view.getAllByRole('radio')[1]);
    expect(onChange).toHaveBeenCalledWith('single');
    await view.unmount();
  });

  it('grows with the sheet it sits in, its words capped like the table\'s, and keeps a finger\'s height on a small one', async () => {
    const drawn = async (scale?: number) => {
      const view = await render(<ChoiceChips choices={CHOICES} value="match" onChange={() => {}} weight="caption" scale={scale} />);
      const chip = StyleSheet.flatten(view.getAllByRole('radio')[0].props.style);
      const label = view.getByText('MATCH', { includeHiddenElements: true });
      const at = { h: chip.minHeight, pad: chip.paddingHorizontal, font: StyleSheet.flatten(label.props.style).fontSize, cap: label.props.maxFontSizeMultiplier };
      await view.unmount();
      return at;
    };
    const menu = await drawn();
    expect(menu).toEqual({ h: TOUCH_TARGET_MIN, pad: Spacing.sm, font: FontSize.xs, cap: undefined });
    expect(await drawn(2)).toEqual({ h: 2 * menu.h, pad: 2 * menu.pad, font: 2 * menu.font, cap: TABLE_FONT_SCALE_MAX });
    expect((await drawn(0.8)).h).toBe(TOUCH_TARGET_MIN);
  });

  it('speaks an a11yLabel in place of a bare digit', async () => {
    const view = await render(
      <ChoiceChips
        choices={[2, 3].map((n) => ({ value: n, label: String(n), a11yLabel: `${n} players` }))}
        value={2}
        onChange={() => {}}
        weight="digit"
      />
    );
    expect(view.getAllByRole('radio')[0].props.accessibilityLabel).toBe('2 players');
    await view.unmount();
  });
});
