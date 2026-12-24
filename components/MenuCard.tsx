import React from 'react';
import { View, StyleSheet, ViewStyle, DimensionValue } from 'react-native';
import { FontSize, Spacing } from '@/lib/theme';
import { Panel, useOnSlab } from './Panel';
import { takesSlack } from './MenuLayout';
import { SectionLabel } from './SectionLabel';

type Padding = 'sm' | 'md' | 'lg';

interface MenuCardProps {
  children: React.ReactNode;
  title?: string;
  style?: ViewStyle;
  width?: DimensionValue;
  padding?: Padding;
  /** Reaches the floor of whatever height the screen was given. */
  grow?: boolean;
  /** Unlit and flat: something here cannot be used yet. */
  muted?: boolean;
  contentStyle?: ViewStyle;
}

export function MenuCard({ children, title, style, width = '100%', padding = 'md', grow = false, muted = false, contentStyle }: MenuCardProps) {
  const onSlab = useOnSlab();
  return (
    <View style={[styles.wrapper, grow && takesSlack, { width }, style]}>
      {title && (
        <SectionLabel style={onSlab ? styles.titleOnSlab : styles.title}>{title}</SectionLabel>
      )}
      {onSlab ? (
        <View style={[grow && styles.cardGrow, contentStyle]}>{children}</View>
      ) : (
        <Panel style={[styles.card, muted && styles.cardMuted, paddingStyles[padding], grow && styles.cardGrow, contentStyle]}>
          {children}
        </Panel>
      )}
    </View>
  );
}

const paddingStyles = StyleSheet.create({
  sm: { padding: Spacing.sm },
  md: { padding: Spacing.md },
  lg: { padding: Spacing.lg },
});

const styles = StyleSheet.create({
  wrapper: { marginBottom: Spacing.md },
  title: {
    marginBottom: Spacing.xs,
    paddingLeft: Spacing.xs,
  },
  titleOnSlab: { fontSize: FontSize.lg, marginBottom: Spacing.sm },
  // The same rule as the wrapper, and not `flex: 1`, whose zero basis shrinks:
  // this card clips what it cannot fit (`overflow: 'hidden'` below), so being
  // squeezed loses the tail of a list rather than scrolling it.
  cardGrow: takesSlack,
  card: { overflow: 'hidden' },
  cardMuted: { boxShadow: 'none' },
});
