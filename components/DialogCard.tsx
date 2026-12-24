import React, { type ReactNode } from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated from "react-native-reanimated";
import { SlabKey } from "@/components/parts/Slab";
import { SheetIn } from "@/components/sheetMotion";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { Colors, Enamel, IconSize, PanelEdge, Radius, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";

const CARD_MAX_W = 380;
const CLOSE = 36;

/** The dimming a dialog stands on, which lets the screen under it show. */
export const dialogBackdrop: ViewStyle = {
  flex: 1,
  backgroundColor: Colors.overlay,
  justifyContent: "center",
  alignItems: "center",
  padding: Spacing.lg,
};

/** Every dialog's one row above its body: the title, and the way out in the corner where nothing has to be answered. */
export function DialogTitle({ title, lines, close, lead, style }: { title: string; lines?: number; lead?: ReactNode; close?: { label: string; onPress: () => void }; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.titleRow, close && styles.titleRowClosable, style]}>
      {lead}
      <Text style={styles.title} accessibilityRole="header" numberOfLines={lines}>
        {title}
      </Text>
      {close && (
        <SlabKey label={close.label} onPress={close.onPress} plate={CLOSE}>
          <Ionicons name="close-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />
        </SlabKey>
      )}
    </View>
  );
}

/**
 * The one card every dialog is: a wide slab of black enamel the room shows through a little, rising into place. A Modal's own host
 * view is not an accessibility element on iOS, so this is what confines VoiceOver to the dialog.
 */
export function DialogCard({ title, titleLines, close, lead, style, children }: {
  title: string;
  titleLines?: number;
  /** Stands before the title: whose dialog it is. */
  lead?: ReactNode;
  close?: { label: string; onPress: () => void };
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const reduceMotion = usePrefersReducedMotion();
  return (
    <Animated.View entering={reduceMotion ? undefined : SheetIn.below} style={[styles.card, style]} accessibilityViewIsModal accessibilityRole="none">
      <DialogTitle title={title} lines={titleLines} close={close} lead={lead} />
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: "100%",
    maxWidth: CARD_MAX_W,
    borderRadius: Radius.lg,
    backgroundColor: Enamel.ground,
    boxShadow: PanelEdge,
    padding: Spacing.lg,
    gap: Spacing.cosy,
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  titleRowClosable: { minHeight: TOUCH_TARGET_MIN, marginTop: -Spacing.sm, marginRight: -Spacing.sm },
  title: { ...Type.heading, flex: 1 },
});
