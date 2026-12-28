import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { setWindow } from './harness/env';
import { render, fireEvent } from '@testing-library/react-native';

import { Track } from '@/components/parts/Track';
import { matchLengthOptions } from '@/lib/matchLengthLabel';
import type { TFn } from '@/lib/i18n';
import { FontSize, TOUCH_TARGET_MIN } from '@/lib/theme';
import { en } from '@/locales/en';
import { it as italian } from '@/locales/it';
import { sq } from '@/locales/sq';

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

  it('keeps every word whole beside a title for text twice as large, and no taller than the row has', async () => {
    await setWindow({ width: 844, height: 390, fontScale: 2 });
    const view = await render(<Track views options={['Profilo', 'Medaglie', 'Personalizza'].map((label) => ({ value: label, label }))} value="Profilo" onChange={() => {}} width={320} />);
    const size = StyleSheet.flatten(view.getByText('Personalizza', { includeHiddenElements: true }).props.style).fontSize;
    expect('Personalizza'.length * 0.5 * size * 2).toBeLessThan(320 / 3);
    expect(StyleSheet.flatten(view.getAllByRole('tab')[0].props.style).height).toBeLessThan(70);
    await view.unmount();
  });

  it('sets its words in one of the sizes there are, whatever room they have', async () => {
    await setWindow({ width: 844, height: 390, fontScale: 1 });
    const steps = Object.values(FontSize);
    for (const options of [OPTIONS, ['Gioco', 'Account', 'Aiuto'], ['Përshtatëse', 'E shpejtë', 'Me katër ngjyra'], ['2', '3', '4']]) {
      const said = options.map((o) => (typeof o === 'string' ? { value: o, label: o, detail: undefined } : o));
      for (const width of [180, 236, 320, 377, 480]) {
        for (const k of [0.87, 1, 1.156, 1.6]) {
          const view = await render(<Track options={said} value={said[0].value} onChange={() => {}} width={width} k={k} />);
          for (const { label, detail } of said)
            for (const words of [label, detail])
              if (words) expect(steps).toContain(StyleSheet.flatten(view.getByText(words, { includeHiddenElements: true }).props.style).fontSize);
          await view.unmount();
        }
      }
    }
  });

  it('says a match length on one line in every language, and whole wherever its keys have the room', async () => {
    await setWindow({ width: 844, height: 390, fontScale: 1 });
    for (const locale of [en, italian, sq]) {
      const options = matchLengthOptions(4, ((key: keyof typeof en) => locale[key]) as TFn);
      for (const width of [190, 220, 312, 344]) {
        const view = await render(<Track byLabel options={options} value="match" onChange={() => {}} width={width} />);
        const said = options.map(({ label, short = label }) => {
          const as = (words: string) => view.queryByText(words, { includeHiddenElements: true, normalizer: (text) => text });
          if (width > 300) return as(label);
          return as(label.replaceAll(' ', '\u00a0')) ?? as(short.replaceAll(' ', '\u00a0'));
        });
        expect(said).not.toContain(null);
        await view.unmount();
      }
    }
  });

  it('stands its options in rows where it is given columns, a finger high each', async () => {
    const view = await render(<Track options={[1, 2, 3, 4].map((n) => ({ value: n, label: `Reason number ${n}` }))} value={1} onChange={() => {}} columns={2} width={300} />);
    const boxes = view.getAllByRole('radio').map((option) => StyleSheet.flatten(option.props.style));
    expect(boxes.map(({ left, top }) => [left, top])).toEqual([[0, 0], [150, 0], [0, boxes[0].height], [150, boxes[0].height]]);
    expect(boxes[0].height).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
    await view.unmount();
  });
});
