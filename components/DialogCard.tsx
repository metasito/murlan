import React, { useState, type ReactNode } from "react";
import { ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated from "react-native-reanimated";
import { SlabKey } from "@/components/parts/Slab";
import { InsideFades, SLAB_FADE_H } from "@/components/BackdropFade";
import { tableScale } from "@/components/cardFaceModel";
import { pastPhone } from "@/components/seatLayout";
import { useLanding } from "@/components/sheetMotion";
import { fitStep, KEY_LETTER, longestWord } from "@/components/nameFit";
import { useMoreBelow } from "@/components/useMoreBelow";
import { a11yHidden } from "@/lib/a11y";
import { useFontScale, useOrientedWindow } from "@/lib/device/orientation";
import { Enamel, FontSize, IconSize, Radius, Spacing, Surface, TOUCH_TARGET_MIN, Type, TEXT_FIT_MIN_SCALE } from "@/lib/theme";

const CARD_MAX_W = 420;
/** What a face at its left adds to it. */
const FACE_W = 60;
const CLOSE = 36;
const LARGEST = 1.5;

/** How much larger than on a phone a question is drawn. */
export function useDialogScale(): number {
  return Math.min(LARGEST, pastPhone(tableScale(useOrientedWindow())));
}

/** Where a dialog stands, on the ground AppModal darkens under it. */
export const dialogBackdrop: ViewStyle = {
  flex: 1,
  justifyContent: "center",
  alignItems: "center",
  padding: Spacing.lg,
};

/** Every dialog's one row above its body: the title, and the way out in the corner where nothing has to be answered. */
export function DialogTitle({ title, lines, close, lead, more, style, k = 1 }: { title: string; k?: number; lines?: number; lead?: ReactNode; more?: ReactNode; close?: { label: string; onPress: () => void }; style?: StyleProp<ViewStyle> }) {
  const [w, setW] = useState(0);
  const text = useFontScale();
  // A long username is one word, which the web would cut or break: it is set smaller instead.
  const letters = lines === 1 ? title.length : longestWord(title);
  const full = styles.title.fontSize;
  const size = w > 0 ? fitStep(letters, w / text / k, { letter: KEY_LETTER, least: FontSize.sm, full }) : full;
  return (
    <View style={[styles.titleRow, close && styles.titleRowClosable, style]}>
      {lead}
      <Text onLayout={(e) => setW(e.nativeEvent.layout.width)} style={[styles.title, { fontSize: size * k }]} accessibilityRole="header" numberOfLines={lines} adjustsFontSizeToFit={lines != null} minimumFontScale={TEXT_FIT_MIN_SCALE}>
        {title}
      </Text>
      {more}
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
export function DialogCard({ title, titleLines, untitled = false, close, lead, more, face, style, k = 1, children }: {
  title: string;
  /** Gives the title row's height to the body, where a keyboard leaves too little for both. */
  untitled?: boolean;
  titleLines?: number;
  /** Stands before the title: whose dialog it is. */
  lead?: ReactNode;
  /** A key before the one that closes. */
  more?: ReactNode;
  close?: { label: string; onPress: () => void };
  /** Whom it is about, in the slab at the left of everything it says. */
  face?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** `useDialogScale`, of a card that draws its own words and keys as large. */
  k?: number;
  children: ReactNode;
}) {
  const lands = useLanding();
  return (
    <Animated.View style={[styles.card, face !== undefined && styles.faced, k !== 1 && { maxWidth: (CARD_MAX_W + (face !== undefined ? FACE_W : 0)) * k, padding: Spacing.lg * k, gap: Spacing.roomy * k }, style, lands]} accessibilityViewIsModal accessibilityRole="none">
      {face}
      <View style={[styles.says, face !== undefined && styles.beside, k !== 1 && { gap: Spacing.cosy * k }]}>
        {!untitled && <DialogTitle title={title} lines={titleLines} close={close} lead={lead} more={more} k={k} />}
        {children}
      </View>
    </Animated.View>
  );
}

/** What a dialog says and asks for, above its keys: it gives up what large text or the keyboard takes and scrolls, so the keys stay in reach. */
export function DialogBody({ children }: { children: ReactNode }) {
  const { hasMore, hasPast, scroller } = useMoreBelow(SLAB_FADE_H);
  return (
    <View style={styles.body}>
      <ScrollView contentContainerStyle={styles.bodyWithin} keyboardShouldPersistTaps="handled" {...scroller}>
        {children}
      </ScrollView>
      <InsideFades hasPast={hasPast} hasMore={hasMore} />
    </View>
  );
}

/** People in a dialog, side by side: they scroll where there are more than its width takes. */
export function DialogRow({ style, contentStyle, children }: { style?: StyleProp<ViewStyle>; contentStyle: StyleProp<ViewStyle>; children: ReactNode }) {
  const { hasMore, hasPast, scroller } = useMoreBelow(SLAB_FADE_H, { sideways: true });
  return (
    <View style={style}>
      <ScrollView testID="dialog-row" horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={contentStyle} {...scroller}>
        {children}
      </ScrollView>
      <InsideFades hasPast={hasPast} hasMore={hasMore} sideways />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: "100%",
    maxWidth: CARD_MAX_W,
    maxHeight: "100%",
    borderRadius: Radius.lg,
    ...Surface.ground,
    padding: Spacing.lg,
  },
  faced: { flexDirection: "row", alignItems: "center", gap: Spacing.roomy, maxWidth: CARD_MAX_W + FACE_W },
  says: { flexShrink: 1, minHeight: 0, gap: Spacing.cosy },
  beside: { flex: 1, alignSelf: "stretch", justifyContent: "center" },
  /** The ring of a field in focus reaches past it, and a scroller cuts what does. */
  body: { flexShrink: 1, minHeight: 0, margin: -Spacing.xs },
  bodyWithin: { gap: Spacing.cosy, padding: Spacing.xs },
  titleRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  titleRowClosable: { minHeight: TOUCH_TARGET_MIN, marginTop: -Spacing.sm, marginRight: -Spacing.sm },
  /** The web lets a long name push past the card without it. */
  title: { ...Type.heading, flex: 1, minWidth: 0 },
});
