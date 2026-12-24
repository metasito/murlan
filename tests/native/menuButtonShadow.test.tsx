import { describe, it, expect } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';

import { MenuButton } from '@/components/MenuButton';
import { Colors } from '@/lib/theme';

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

// iOS reads `overflow: hidden` as masksToBounds, and a masked layer casts no shadow.
describe('MenuButton casts its shadow from a view that does not clip', () => {
  it.each(['primary', 'secondary', 'danger'] as const)('%s', async (variant) => {
    const styles = await renderedStyles(variant);
    const clipped = styles.filter((s) => s.overflow === 'hidden');
    expect(clipped).not.toHaveLength(0);
    expect(clipped.every((s) => s.boxShadow === undefined)).toBe(true);
    expect(styles.some((s) => s.boxShadow !== undefined && s.overflow !== 'hidden')).toBe(true);
  });
});

describe('the ghost tier is a text link', () => {
  it('casts no shadow', async () => {
    const styles = await renderedStyles('ghost');
    expect(styles.length).toBeGreaterThan(2);
    expect(styles.filter((s) => s.boxShadow !== undefined || s.shadowOpacity !== undefined)).toEqual([]);
  });

  it('is gold Inter 600', async () => {
    const styles = await renderedStyles('ghost');
    const label = styles.find((s) => typeof s.fontFamily === 'string');
    expect(label).toMatchObject({ fontFamily: 'SpecialGothic_Name', color: Colors.accentText });
  });
});
