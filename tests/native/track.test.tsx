import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { render, fireEvent } from '@testing-library/react-native';

import { Track } from '@/components/parts/Track';
import { TOUCH_TARGET_MIN } from '@/lib/theme';

const OPTIONS = [
  { value: 'match', label: 'MATCH', detail: 'first to 100' },
  { value: 'single', label: 'SINGLE', detail: 'one round' },
];

describe('Track', () => {
  it('exposes one accessible node per option, carrying its selected state', async () => {
    const view = await render(<Track options={OPTIONS} value="match" onChange={() => {}} />);
    const options = view.getAllByRole('radio');
    expect(options.map((option) => option.props.accessibilityState.selected)).toEqual([true, false]);
    // The words are the option's own name, so they must not be reachable twice.
    for (const words of ['MATCH', 'first to 100'])
      expect(view.getByText(words, { includeHiddenElements: true }).props.accessibilityElementsHidden).toBe(true);
    await view.unmount();
  });

  it('reports the value pressed', async () => {
    const onChange = jest.fn();
    const view = await render(<Track options={OPTIONS} value="match" onChange={onChange} />);
    await fireEvent.press(view.getAllByRole('radio')[1]);
    expect(onChange).toHaveBeenCalledWith('single');
    await view.unmount();
  });

  it('speaks an a11yLabel in place of a bare digit', async () => {
    const view = await render(<Track options={[2, 3].map((n) => ({ value: n, label: String(n), a11yLabel: `${n} players` }))} value={2} onChange={() => {}} />);
    expect(view.getAllByRole('radio')[0].props.accessibilityLabel).toBe('2 players');
    await view.unmount();
  });

  it('stands its options in rows where it is given columns, a finger high each', async () => {
    const view = await render(<Track options={[1, 2, 3, 4].map((n) => ({ value: n, label: `Reason number ${n}` }))} value={1} onChange={() => {}} columns={2} width={300} />);
    const boxes = view.getAllByRole('radio').map((option) => StyleSheet.flatten(option.props.style));
    expect(boxes.map(({ left, top }) => [left, top])).toEqual([[0, 0], [150, 0], [0, boxes[0].height], [150, boxes[0].height]]);
    expect(boxes[0].height).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
    await view.unmount();
  });
});
