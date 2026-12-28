import type { ComponentProps, ReactNode } from "react";
import { StyleSheet, View, type AccessibilityProps } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated from "react-native-reanimated";
import { boxStyle } from "@/components/boxStyle";
import { tableFontSize } from "@/components/cardFaceModel";
import { Slab, SlabKey } from "@/components/parts/Slab";
import { Leaves, useLanding } from "@/components/sheetMotion";
import type { Rect } from "@/components/tableLayout";
import { A11yStatus, A11yVeil, a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { Enamel, Font, IconSize, TableLook } from "@/lib/theme";
import { CLOTH_SLAB, LINE_SLAB, LOW_SLAB } from "./clothSlabModel";
import { TableText } from "./TableText";

type Glyph = ComponentProps<typeof Ionicons>["name"];

/** What the table says over its cloth: a slab in the middle of `at`, or `low` on its foot in a single row, who or what it is about at its left, one sentence with a side note, and the ways on from there. */
export function ClothSlab({ at, scale: u, testID, veil = {}, lead, sentence, note, noteID, alert = false, low = false, children }: {
  at: Rect;
  /** The furniture's. */
  scale: number;
  testID: string;
  veil?: AccessibilityProps;
  /** Whom or what it is about. */
  lead?: ReactNode;
  sentence: string;
  note?: string;
  noteID?: string;
  /** Read out as it comes. Without, whoever draws it says it. */
  alert?: boolean;
  /** All in one row on the foot of `at`, a room as low as `TableLayout.underPile`: only the most cards a hand holds reach up to it, so its air goes to the pile. */
  low?: boolean;
  /** Its keys. */
  children?: ReactNode;
}) {
  const reduceMotion = usePrefersReducedMotion();
  const lands = useLanding();
  const px = CLOTH_SLAB;
  return (
    <Animated.View
      testID={testID}
      pointerEvents="box-none"
      {...veil}
      exiting={reduceMotion ? undefined : Leaves}
      style={[styles.place, low && styles.low, boxStyle(at)]}
    >
      <A11yVeil veil={veil}>
        <Animated.View pointerEvents="box-none" style={lands}>
          {alert && <A11yStatus label={[sentence, note].filter(Boolean).join(". ")} role="alert" live="assertive" />}
          <Slab k={u} corner={px.corner} style={{ maxWidth: at.w, paddingHorizontal: px.side * u, paddingVertical: (low ? LOW_SLAB.over : px.over) * u, gap: px.apart * u, ...(low && { ...styles.row, minHeight: (LOW_SLAB.key + 2 * LOW_SLAB.over) * u }) }}>
            <View {...a11yHidden()} style={[styles.said, low && styles.words, { gap: px.apart * u }]}>
              {lead}
              <SlabWords scale={u} sentence={sentence} note={note} noteID={noteID} start={lead !== undefined} />
            </View>
            {children !== undefined && <View style={[styles.keys, { gap: px.apart * u }]}>{children}</View>}
          </Slab>
        </Animated.View>
      </A11yVeil>
    </Animated.View>
  );
}

/** A slab's one sentence, and what it adds to it. */
export function SlabWords({ scale: u, sentence, sentenceID, note, noteID, start = false }: { scale: number; sentence: string; sentenceID?: string; note?: string; noteID?: string; start?: boolean }) {
  const px = CLOTH_SLAB;
  const align = start ? styles.start : styles.centred;
  return (
    <View style={styles.words}>
      <TableText testID={sentenceID} style={[styles.sentence, align, { fontSize: tableFontSize(px.text, u), lineHeight: px.line * u }]}>{sentence}</TableText>
      {note !== undefined && <TableText testID={noteID} style={[styles.note, align, { fontSize: tableFontSize(px.note, u), lineHeight: px.noteLine * u }]}>{note}</TableText>}
    </View>
  );
}

/** A few words with their mark, against the right end of the table's place for sentences; a key where there is something to do about it. */
export function LineSlab({ at, scale: u, testID, icon, text, label, onPress }: { at: Rect; scale: number; testID: string; icon: Glyph; text: string; label?: string; onPress?: () => void }) {
  const reduceMotion = usePrefersReducedMotion();
  const lands = useLanding();
  const px = LINE_SLAB;
  const words = (
    <View style={[styles.line, { maxWidth: at.w, height: at.h, paddingHorizontal: px.side * u, gap: px.apart * u }]}>
      <Ionicons name={icon} size={tableFontSize(IconSize.s, u)} color={onPress ? TableLook.gold : TableLook.ivory} {...a11yHidden()} />
      <TableText numberOfLines={2} {...a11yHidden(onPress !== undefined)} style={[styles.lineText, { fontSize: tableFontSize(px.text, u), lineHeight: Math.max(px.line * u, tableFontSize(px.text, u) + 1) }]}>{text}</TableText>
    </View>
  );
  return (
    <Animated.View
      testID={testID}
      pointerEvents="box-none"
      exiting={reduceMotion ? undefined : Leaves}
      style={[styles.linePlace, boxStyle(at)]}
    >
      <Animated.View pointerEvents="box-none" style={lands}>
        {onPress ? (
          <SlabKey k={u} corner={px.corner} label={label ?? text} onPress={onPress} face={at.h} style={{ maxWidth: at.w }}>{words}</SlabKey>
        ) : (
          <Slab k={u} corner={px.corner} style={{ maxWidth: at.w }}>{words}</Slab>
        )}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { position: "absolute", alignItems: "center", justifyContent: "center" },
  said: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  low: { justifyContent: "flex-end" },
  row: { flexDirection: "row", alignItems: "center" },
  keys: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  words: { flexShrink: 1 },
  sentence: { fontFamily: Font.title, color: Enamel.slab.ink },
  note: { fontFamily: Font.tableText, color: TableLook.quiet },
  centred: { textAlign: "center" },
  start: { textAlign: "left" },
  linePlace: { position: "absolute", alignItems: "flex-end", justifyContent: "center" },
  line: { flexDirection: "row", alignItems: "center" },
  lineText: { flexShrink: 1, fontFamily: Font.tableText, color: TableLook.ivory },
});
