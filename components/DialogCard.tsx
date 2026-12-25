import React, { type ReactNode } from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated from "react-native-reanimated";
import { SlabKey } from "@/components/parts/Slab";
import { useLanding } from "@/components/sheetMotion";
import { a11yHidden } from "@/lib/a11y";
import { Enamel, IconSize, Radius, Spacing, Surface, TOUCH_TARGET_MIN, Type } from "@/lib/theme";

const CARD_MAX_W = 420;
/** What a face at its left adds to it. */
const FACE_W = 60;
const CLOSE = 36;

/** Where a dialog stands, on the ground AppModal darkens under it. */
export const dialogBackdrop: ViewStyle = {
  flex: 1,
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
 * The one card every dialog is: a wide slab of black enamel, landing in its place. A Modal's own host
 * view is not an accessibility element on iOS, so this is what confines VoiceOver to the dialog.
 */
export function DialogCard({ title, titleLines, close, lead, face, style, children }: {
  title: string;
  titleLines?: number;
  /** Stands before the title: whose dialog it is. */
  lead?: ReactNode;
  close?: { label: string; onPress: () => void };
  /** Whom it is about, in the slab at the left of everything it says. */
  face?: ReactNode;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const lands = useLanding();
  return (
    <Animated.View style={[styles.card, face !== undefined && styles.faced, style, lands]} accessibilityViewIsModal accessibilityRole="none">
      {face}
      <View style={[styles.says, face !== undefined && styles.beside]}>
        <DialogTitle title={title} lines={titleLines} close={close} lead={lead} />
        {children}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: "100%",
    maxWidth: CARD_MAX_W,
    borderRadius: Radius.lg,
    ...Surface.ground,
    padding: Spacing.lg,
  },
  faced: { flexDirection: "row", alignItems: "center", gap: Spacing.roomy, maxWidth: CARD_MAX_W + FACE_W },
  says: { flexShrink: 1, gap: Spacing.cosy },
  beside: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  titleRowClosable: { minHeight: TOUCH_TARGET_MIN, marginTop: -Spacing.sm, marginRight: -Spacing.sm },
  title: { ...Type.heading, flex: 1 },
});
