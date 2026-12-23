import React from 'react';
import { View, StyleSheet, ViewStyle, DimensionValue } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors, Spacing, Radius, Gradient, Highlight, Shadow } from '@/lib/theme';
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
  return (
    <View style={[styles.wrapper, grow && takesSlack, { width }, style]}>
      {title && (
        <SectionLabel style={styles.title}>{title}</SectionLabel>
      )}
      <View style={[styles.card, muted ? styles.cardMuted : styles.cardLit, paddingStyles[padding], grow && styles.cardGrow, contentStyle]}>
        {muted ? null : (
          <LinearGradient
            colors={CARD_GRADIENT}
            start={{ x: 0.2, y: 0 }}
            end={{ x: 0.8, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        )}
        <View pointerEvents="none" style={styles.topHighlight} />
        {children}
      </View>
    </View>
  );
}

const paddingStyles = StyleSheet.create({
  sm: { padding: Spacing.sm },
  md: { padding: Spacing.md },
  lg: { padding: Spacing.lg },
});

// Lit from the top-left, like every other raised surface in the app, so a
// column of cards reads as one lighting model rather than as flat swatches.
const CARD_GRADIENT = Gradient.menuCard;

const styles = StyleSheet.create({
  wrapper: { marginBottom: Spacing.md },
  title: {
    marginBottom: Spacing.xs,
    paddingLeft: Spacing.xs,
  },
  // The same rule as the wrapper, and not `flex: 1`, whose zero basis shrinks:
  // this card clips what it cannot fit (`overflow: 'hidden'` below), so being
  // squeezed loses the tail of a list rather than scrolling it.
  cardGrow: takesSlack,
  card: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  cardLit: { backgroundColor: Colors.panel, ...Shadow.dark },
  cardMuted: { backgroundColor: Colors.bgCard },
  topHighlight: {
    position: 'absolute',
    top: 0, left: Spacing.md, right: Spacing.md,
    height: 1,
    backgroundColor: Highlight.soft,
  },
});
