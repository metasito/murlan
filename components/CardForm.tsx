import React, { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Platform, ScrollView, StyleSheet, Text, View, type TextInputInstance } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { FORM, formRows, type CardPlace } from "@/components/cardPlace";
import { fieldH, FieldsLaid, RuleLine, type Rule } from "@/components/FormField";
import { Says } from "@/components/CardTold";
import { MenuButton } from "@/components/MenuButton";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useFontScale } from "@/lib/device/orientation";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { FontSize, Font, Layer, Menu, Motion, Spacing } from "@/lib/theme";

const KEY = { sm: 48, md: 56 };
/** Narrower than this a field has no room beside what is typed for what is said about it. */
const SAYS_INSIDE = 270;
/** How the row under the fields is shared, where something stands beside the key. */
const KEY_SHARE = 0.35;
const KEY_LEAST = 132;
/** Of the strip a keyboard leaves, the key's. */
const STRIP_KEY = 0.34;
/** Narrower beside two fields that stand side by side, and no wider than it must be beside three. */
const BESIDE_KEY = 0.26;
/** The least a field of the strip is typed into beside the others. */
const BESIDE_LEAST = 150;
/** What the other way in takes of the key's row before it has half of it: its words, whole. */
const OTHER_W = 184;
/** A `clear` form's head, with the views' track in it or a title, and the line under its key, there or not: what is under them keeps its place from one view to the next. */
const CLEAR = { head: 48, foot: 16 };

export interface CardField {
  name: string;
  ref: RefObject<TextInputInstance | null>;
  node: ReactNode;
  /** What stands in it about its refusal; the last of fields refused together says it for all. */
  error?: string;
  /** What it asks for, said over the strip while it is typed in there beside the others. */
  rule?: Rule;
}

/** One line of the form, which goes to its place and never jumps to it; `away` for a field another one stands in front of. */
function Slot({ at, step, away = false, enters = false, shares = false, h, children }: { at: number; step: number; away?: boolean; enters?: boolean; /** In a row of them, an equal part of it. */ shares?: boolean; /** Without one it stands in the form's own flow, as tall as it is. */ h?: number; children: ReactNode }) {
  const reduceMotion = usePrefersReducedMotion();
  const y = useOwnedValue(enters && !reduceMotion ? at - 1 : at);
  const seen = useOwnedValue(away || (enters && !reduceMotion) ? 0 : 1);
  useEffect(() => {
    const to = (value: number, duration: number) => (reduceMotion ? value : withTiming(value, { duration, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never }));
    y.set(to(at, Motion.duration.travel));
    seen.set(to(away ? 0 : 1, away ? Motion.duration.flash : Motion.duration.travel));
  }, [at, away, reduceMotion, seen, y]);
  const flows = h === undefined;
  const placed = useAnimatedStyle(() => ({ opacity: seen.get(), transform: [{ translateY: flows ? 0 : y.get() * step }] }));
  // Its layer never changes: a phone puts views in a new order by taking them out and back in, and a field taken out loses its keyboard.
  return (
    <Animated.View pointerEvents={away ? "none" : "box-none"} style={[{ zIndex: enters ? Layer.felt : Layer.table }, !flows && [styles.slot, { height: h }], shares && styles.share, placed]}>
      {children}
    </Animated.View>
  );
}

/** In a browser a press takes the focus from the field, and its keyboard with it, before the key has answered. */
const KEEPS_FOCUS = Platform.OS === "web" ? ({ onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault() } as object) : null;

/**
 * What is asked on a card: its fields, the quiet way out under the last of them, and the gold key. The first field and the
 * key keep their places however many fields there are. In the strip a keyboard leaves the fields stand side by side; where
 * there is no room for that only the field in use is seen, the key beside it goes on to the next, and all of them stay there to be filled.
 */
export function CardForm({ place, head, headH: headed = FORM.head, title, told = false, fields, rows = 3, refused, submit, link, foot, other, clear = false }: {
  place: CardPlace;
  /** Over the fields: the views' track, or the title. */
  head: ReactNode;
  /** How tall that is. */
  headH?: number;
  /** In the strip, for the head. */
  title: ReactNode;
  /** The title says what came of the form, which goes before a field's rule. */
  told?: boolean;
  fields: readonly CardField[];
  /** How many lines the fields and the link are given room for. */
  rows?: number;
  /** The first field that was refused. */
  refused?: string;
  submit: { label: string; onPress: () => void; loading?: boolean; disabled?: boolean; a11yLabel?: string };
  link?: ReactNode;
  /** Beside the key, or under it on a card that stands upright or a `clear` one, for the room there: how tall it is, and it; `alone` where it has a line of its own. */
  foot?: (w: number, alone?: boolean) => { h: number; node: ReactNode };
  /** Another way in beside the key, as tall as it and never narrower; not in the strip. */
  other?: ReactNode;
  /** The form stands clear of the card's metal over and under it, and its key clear of the fields. */
  clear?: boolean;
}) {
  const { t } = useTranslation();
  const text = useFontScale();
  const { strip, column } = place;
  const [typed, setTyped] = useState(fields[0].name);
  const at = Math.max(0, fields.findIndex(({ name }) => name === typed));
  /** A field's two lines, however large they are set. */
  const stripH = KEY.sm * Math.max(1, text);
  const last = at === fields.length - 1;
  const besideKey = fields.length > 2 ? KEY_LEAST : column.w * BESIDE_KEY;
  const besideW = (column.w - besideKey - fields.length * Spacing.cosy) / fields.length;
  const beside = strip && fields.length > 1 && besideW >= BESIDE_LEAST;
  const oneAtATime = strip && !beside;
  const goesOn = oneAtATime && !last;
  const inside = text <= 1 && column.w >= SAYS_INSIDE;
  const slots = inside || strip;
  const why = fields.find(({ error }) => error)?.error;
  const upright = place.along === "y";
  const under = upright || clear;
  const inRow = column.w - Spacing.cosy;
  const otherW = other ? Math.max(inRow / 2, Math.min(OTHER_W, inRow - KEY_LEAST)) : 0;
  const keyW = other ? inRow - otherW : under ? column.w : Math.max(KEY_LEAST, KEY_SHARE * inRow);
  const footed = foot?.(under ? column.w : inRow - keyW, clear);
  const footGap = clear ? Spacing.cosy : Spacing.sm;
  const underKey = under && footed ? footGap + footed.h : 0;
  const headH = clear ? Math.max(headed, CLEAR.head) : headed;
  const room = clear ? column.h - 2 * Spacing.sm : column.h;
  const overKey = clear && !strip ? Spacing.sm : 0;
  const spared = clear ? Math.max(underKey, footGap + CLEAR.foot) : underKey;
  const lines = clear ? Math.max(rows, 3) : rows;
  const small = strip || (clear && !inside) || room < headH + KEY.md + spared + overKey + lines * KEY.sm + (lines + 1) * Spacing.sm;
  const keyH = small ? KEY.sm : KEY.md;
  const footH = under ? keyH + underKey : Math.max(keyH, footed?.h ?? 0);
  const { row, gap } = formRows(rows, room, clear ? headH * text : headH, footH + overKey + (clear ? fields.length * fieldH(text, 0) : 0), clear && inside ? Spacing.sm : undefined);
  const step = strip ? 0 : row + gap;

  const inputs = useRef(fields);
  useEffect(() => {
    inputs.current = fields;
  });
  useEffect(() => {
    if (strip && refused) inputs.current.find(({ name }) => name === refused)?.ref.current?.focus();
  }, [refused, strip]);

  const key = (
    <View {...(strip ? KEEPS_FOCUS : null)} style={strip ? { width: beside ? besideKey : column.w * STRIP_KEY } : footed || other ? { width: keyW } : styles.keyWhole}>
      <MenuButton
        label={goesOn ? t("result.nextRound") : submit.label}
        accessibilityLabel={goesOn ? undefined : submit.a11yLabel}
        onPress={goesOn ? () => fields[at + 1].ref.current?.focus() : submit.onPress}
        size={small ? "sm" : "md"}
        variant="primary"
        loading={submit.loading}
        disabled={submit.disabled}
      />
    </View>
  );
  const { rule } = fields[at];
  const [first] = useState(() => fields.map(({ name }) => name));
  const h = !slots || beside ? undefined : strip ? stripH : row;
  return (
    <View style={styles.whole}>
      <ScrollView style={styles.scroller} contentContainerStyle={[styles.form, { gap: strip ? Spacing.sm : gap }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false} testID="card-form">
        <View style={strip ? [styles.stripHead, beside && fields.some((field) => field.rule) && styles.stripRules] : { minHeight: headH, justifyContent: "center" }}>
          {!strip ? head : why && (beside || !fields[at].error) ? <Says text={why} of="failed" bare /> : beside && rule && !told ? <View style={{ marginLeft: at * (besideW + Spacing.cosy) }}><RuleLine {...rule} /></View> : title}
          {oneAtATime && fields.length > 1 && <Text style={styles.count} {...a11yHidden()}>{`${at + 1}/${fields.length}`}</Text>}
        </View>
        <View style={strip ? styles.stripRow : { gap }}>
          <View testID="card-fields" style={[strip && styles.share, beside && styles.sideBySide, slots ? { height: strip ? stripH : rows * row + (rows - 1) * gap } : { gap }]}>
            {fields.map(({ name, node }, i) => (
              <Slot key={name} at={strip ? 0 : i} step={step} h={h} shares={beside} away={oneAtATime && i !== at} enters={!first.includes(name)}>
                <FieldsLaid value={{ tall: strip ? stripH : (h ?? (clear ? row : undefined)), inside: slots, spares: clear, away: beside || (oneAtATime && i !== at), onTyping: () => setTyped(name) }}>{node}</FieldsLaid>
              </Slot>
            ))}
            {link && !strip && <Slot key="link" at={fields.length} step={step} h={h}><View style={styles.link}>{link}</View></Slot>}
          </View>
          {strip && key}
        </View>
      </ScrollView>
      {!strip && (
        <View testID="card-foot" style={[styles.foot, under && styles.footUnder, under && { gap: footGap }, { marginTop: gap + overKey - Spacing.xs, minHeight: slots ? footH : undefined }]}>
          {other ? <View style={styles.ways}>{key}<View style={{ width: otherW }}>{other}</View></View> : key}
          {footed && <View style={!under && styles.share}>{footed.node}</View>}
        </View>
      )}
      {!strip && <View style={[styles.low, !clear && styles.lowGives]} />}
    </View>
  );
}

const styles = StyleSheet.create({
  /** Its rings and the keys' sides reach past the column, and a scroller cuts what does. */
  whole: { flex: 1, justifyContent: "center", marginVertical: -Spacing.xs },
  /** No taller than the fields, and shorter where they do not fit: the keys and what stands under them are always seen. */
  scroller: { flexGrow: 0, marginHorizontal: -Spacing.xs },
  form: { padding: Spacing.xs },
  slot: { position: "absolute", left: 0, right: 0, top: 0 },
  link: { flex: 1, alignItems: "flex-end", justifyContent: "center" },
  keyWhole: { flexGrow: 1 },
  sideBySide: { flexDirection: "row", gap: Spacing.cosy },
  share: { flex: 1 },
  foot: { flexDirection: "row", alignItems: "center", gap: Spacing.cosy, flexShrink: 0 },
  /** As much as there is over the head. */
  low: { height: Spacing.xs, flexShrink: 0 },
  /** Where a point or two is missing it goes before any of the fields do. */
  lowGives: { flexShrink: 1_000_000 },
  footUnder: { flexDirection: "column", alignItems: "stretch" },
  ways: { flexDirection: "row", gap: Spacing.cosy },
  stripHead: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  /** As tall as the tallest of what is said there, so that the fields under it never move. */
  stripRules: { minHeight: Spacing.lg },
  stripRow: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.cosy },
  count: { marginLeft: "auto", fontFamily: Font.text, fontSize: FontSize.sm, color: Menu.words, fontVariant: ["tabular-nums"] },
});
