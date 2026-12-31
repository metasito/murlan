import { describe, it, expect } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';

import { MenuButton } from '@/components/MenuButton';
import { SIDE as KEY_SIDE } from '@/components/parts/GoldButton';
import { SlabKey } from '@/components/parts/Slab';
import { Enamel, Font } from '@/lib/theme';

async function renderedStyles(variant: 'primary' | 'secondary' | 'danger' | 'ghost') {
  const view = await render(<MenuButton label="Gioca" variant={variant} onPress={() => {}} />);
  const styles: Record<string, unknown>[] = [];
  const walk = (node: any): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    styles.push(StyleSheet.flatten(node.props?.style) ?? {});
    walk(node.children);
  };
  walk(view.toJSON());
  await view.unmount();
  return styles;
}

const SIDE = { primary: Enamel.gold.side, secondary: Enamel.slab.side, danger: Enamel.red.side, ghost: Enamel.slab.side };

// iOS reads `overflow: hidden` as masksToBounds, and a masked layer casts no shadow.
describe('MenuButton stands on an edge of its own', () => {
  it.each(['primary', 'secondary', 'danger', 'ghost'] as const)('%s', async (variant) => {
    const styles = await renderedStyles(variant);
    expect(styles.filter((s) => s.overflow === 'hidden' && (s.boxShadow || s.shadowOpacity || s.elevation))).toEqual([]);
    expect(styles.filter((s) => s.backgroundColor === SIDE[variant])).toHaveLength(1);
  });
});

it('the ghost tier is a black key with white words', async () => {
  const styles = await renderedStyles('ghost');
  const label = styles.find((s) => typeof s.fontFamily === 'string');
  expect(label).toMatchObject({ fontFamily: Font.display, color: Enamel.slab.ink });
});

it('two keys side by side end on one line, whatever they are made of', async () => {
  const feet: unknown[] = [];
  for (const variant of ['primary', 'secondary', 'danger', 'ghost'] as const) feet.push(...(await renderedStyles(variant)).map((s) => s.paddingBottom).filter(Boolean));
  expect(new Set(feet)).toEqual(new Set([KEY_SIDE]));
});

it('a slab paired with a gold key keeps its side within its size, as deep as that one', async () => {
  const view = await render(<SlabKey label="Guarda" paired onPress={() => {}}><></></SlabKey>);
  const drawn = JSON.stringify(view.toJSON());
  expect(drawn).toContain(`"paddingBottom":${KEY_SIDE}`);
  expect(drawn).toContain(`0px ${KEY_SIDE}px 0px ${Enamel.slab.side}`);
});
