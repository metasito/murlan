import React, { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Platform, ScrollView, StyleSheet, Text, View, type TextInputInstance } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { FORM, formRows, type CardPlace } from "@/components/cardPlace";
import { FieldsLaid } from "@/components/FormField";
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
/** Narrower beside fields that stand side by side. */
const BESIDE_KEY = 0.26;
/** The least a field of the strip is typed into beside the others. */
const BESIDE_LEAST = 150;

export interface CardField {
  name: string;
  ref: RefObject<TextInputInstance | null>;
  node: ReactNode;
  /** What stands in it about its refusal; the last of fields refused together says it for all. */
  error?: string;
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
  return (
    <Animated.View pointerEvents={away ? "none" : "box-none"} style={[!flows && [styles.slot, { height: h, zIndex: away || enters ? Layer.felt : Layer.table }], shares && styles.share, placed]}>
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
export function CardForm({ place, head, headH = FORM.head, title, fields, rows = 3, refused, submit, link, foot, other }: {
  place: CardPlace;
  /** Over the fields: the views' track, or the title. */
  head: ReactNode;
  /** How tall that is. */
  headH?: number;
  /** In the strip, for the head. */
  title: ReactNode;
  fields: readonly CardField[];
  /** How many lines the fields and the link are given room for. */
  rows?: number;
  /** The first field that was refused. */
  refused?: string;
  submit: { label: string; onPress: () => void; loading?: boolean; a11yLabel?: string };
  link?: ReactNode;
  /** Beside the key, or under it on a card that stands upright, for the room there: how tall it is, and it. */
  foot?: (w: number) => { h: number; node: ReactNode };
  /** Another way in, on a line of its own under all of that and as tall as the key; not in the strip. */
  other?: ReactNode;
}) {
  const { t } = useTranslation();
  const text = useFontScale();
  const { strip, column } = place;
  const [typed, setTyped] = useState(fields[0].name);
  const at = Math.max(0, fields.findIndex(({ name }) => name === typed));
  /** A field's two lines, however large they are set. */
  const stripH = KEY.sm * Math.max(1, text);
  const last = at === fields.length - 1;
  const beside = strip && fields.length > 1 && (column.w * (1 - BESIDE_KEY) - fields.length * Spacing.cosy) / fields.length >= BESIDE_LEAST;
  const oneAtATime = strip && !beside;
  const goesOn = oneAtATime && !last;
  const inside = text <= 1 && column.w >= SAYS_INSIDE;
  const slots = inside || strip;
  const why = fields.find(({ error }) => error)?.error;
  const upright = place.along === "y";
  const keyW = upright ? column.w : Math.max(KEY_LEAST, KEY_SHARE * (column.w - Spacing.cosy));
  const footed = foot?.(upright ? keyW : column.w - Spacing.cosy - keyW);
  const underKey = upright && footed ? Spacing.sm + footed.h : 0;
  const otherH = (key: number) => (other && !strip ? key + Spacing.cosy : 0);
  const small = strip || column.h < headH + KEY.md + underKey + otherH(KEY.md) + rows * KEY.sm + (rows + 1) * Spacing.sm;
  const keyH = small ? KEY.sm : KEY.md;
  const footH = upright ? keyH + underKey : Math.max(keyH, footed?.h ?? 0);
  const { row, gap } = formRows(rows, column.h, headH, footH + otherH(keyH));
  const step = strip ? 0 : row + gap;

  const inputs = useRef(fields);
  useEffect(() => {
    inputs.current = fields;
  });
  useEffect(() => {
    if (strip && refused) inputs.current.find(({ name }) => name === refused)?.ref.current?.focus();
  }, [refused, strip]);

  const key = (
    <View {...(strip ? KEEPS_FOCUS : null)} style={strip ? { width: column.w * (beside ? BESIDE_KEY : STRIP_KEY) } : footed ? { width: keyW } : styles.whole}>
      <MenuButton
        label={goesOn ? t("result.nextRound") : submit.label}
        accessibilityLabel={goesOn ? undefined : submit.a11yLabel}
        onPress={goesOn ? () => fields[at + 1].ref.current?.focus() : submit.onPress}
        size={small ? "sm" : "md"}
        variant="primary"
        loading={submit.loading}
      />
    </View>
  );
  const [first] = useState(() => fields.map(({ name }) => name));
  const h = !slots || beside ? undefined : strip ? stripH : row;
  return (
    <ScrollView style={styles.scroller} contentContainerStyle={[styles.form, { gap: strip ? Spacing.sm : gap }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false} testID="card-form">
      <View style={strip ? styles.stripHead : { minHeight: headH, justifyContent: "center" }}>
        {!strip ? head : why && (beside || !fields[at].error) ? <Says text={why} of="failed" bare /> : title}
        {oneAtATime && fields.length > 1 && <Text style={styles.count} {...a11yHidden()}>{`${at + 1}/${fields.length}`}</Text>}
      </View>
      <View style={strip ? styles.stripRow : { gap }}>
        <View testID="card-fields" style={[strip && styles.share, beside && styles.sideBySide, slots ? { height: strip ? stripH : rows * row + (rows - 1) * gap } : { gap }]}>
          {fields.map(({ name, node }, i) => (
            <Slot key={name} at={strip ? 0 : i} step={step} h={h} shares={beside} away={oneAtATime && i !== at} enters={!first.includes(name)}>
              <FieldsLaid value={{ tall: strip ? stripH : h, inside: slots, away: beside || (oneAtATime && i !== at), onTyping: () => setTyped(name) }}>{node}</FieldsLaid>
            </Slot>
          ))}
          {link && !strip && <Slot key="link" at={fields.length} step={step} h={h}><View style={styles.link}>{link}</View></Slot>}
        </View>
        <View style={strip ? undefined : [styles.foot, upright && styles.footUpright, { minHeight: slots ? footH : undefined }]}>
          {key}
          {footed && !strip && <View style={!upright && styles.share}>{footed.node}</View>}
        </View>
      </View>
      {other && !strip && <View style={{ height: keyH }}>{other}</View>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  /** Its rings and the keys' sides reach past the column, and a scroller cuts what does. */
  scroller: { flex: 1, margin: -Spacing.xs },
  form: { flexGrow: 1, justifyContent: "center", padding: Spacing.xs },
  slot: { position: "absolute", left: 0, right: 0, top: 0 },
  link: { flex: 1, alignItems: "flex-end", justifyContent: "center" },
  whole: { flexGrow: 1 },
  sideBySide: { flexDirection: "row", gap: Spacing.cosy },
  share: { flex: 1 },
  foot: { flexDirection: "row", alignItems: "center", gap: Spacing.cosy },
  footUpright: { flexDirection: "column", alignItems: "stretch", gap: Spacing.sm },
  stripHead: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  stripRow: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.cosy },
  count: { marginLeft: "auto", fontFamily: Font.text, fontSize: FontSize.sm, color: Menu.words, fontVariant: ["tabular-nums"] },
});
