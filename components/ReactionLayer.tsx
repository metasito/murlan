// Emoji reactions and ready-made phrases for the online table.
//
// Split into three pieces because they render in three different places: the
// trigger is the key at the table's top right, the tray opens under it, and the
// emojis and phrases themselves show by their sender's seat. The <GameTable> slots (`railExtra`,
// `overlays`) keep each one where it belongs.

import React, { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, Image, Platform, Text, StyleSheet, Pressable, View, type DimensionValue } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  withSequence,
  withSpring,
  Easing,
  ReduceMotion,
  type SharedValue,
} from "react-native-reanimated";
import { Colors, Enamel, Font, FontSize, Layer, Menu, Motion, motionMs, PanelEdge, Radius, Reading, Spacing, TableLook } from "@/lib/theme";
import { useRoomMode } from "@/components/roomMode";
import { SheetIn } from "@/components/sheetMotion";
import { eased } from "@/components/parts/camera";
import { useSink } from "@/components/parts/press";
import { Slab } from "@/components/parts/Slab";
import { seatDirection, type FlyDirection } from "@/components/seatLayout";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { phrasePlace, phraseSet } from "@/components/phrasePlaces";
import { inTwo, TRAY, type TrayPlace } from "@/components/trayPlace";
import type { TableLayout, TableStage } from "@/components/tableLayout";
import { PHRASE_TTL_MS, useTableReactions, type TableEmoji, type TablePhrase } from "@/lib/reactions";
import { PHRASES, REACTIONS, type Phrase, type Reaction } from "@/shared/reactions";
import { useTranslation, type TranslationKey } from "@/lib/i18n";
import { a11yDialog, a11yHidden, A11yStatus } from "@/lib/a11y";
import { byTestId, enterFocus, onFocusLeft, restoreFocus } from "@/lib/focus";
import type { RailTray } from "@/components/GameTable";
import { RailKnob, type KnobSize } from "@/components/table/chrome";
import { TableText } from "@/components/table/TableText";
import { useBackToClose, useEscapeToClose } from "@/components/table/useDismissKeys";
import { HAND_STOP } from "@/components/table/useTableKeys";
import { KnobGlyph } from "@/components/table/knobGlyph";

// The spoken word travels with the glyph: a label built from the glyph alone leaves
// the announcement to the OS's emoji pronunciation.
const LABEL_KEYS = {
  "😂": "reactionLayer.emoji.laugh",
  "🔥": "reactionLayer.emoji.fire",
  "😤": "reactionLayer.emoji.frustrated",
  "👏": "reactionLayer.emoji.applause",
  "😱": "reactionLayer.emoji.shock",
  "🤡": "reactionLayer.emoji.clown",
  "💣": "reactionLayer.emoji.bomb",
  "👑": "reactionLayer.emoji.crown",
} as const satisfies Record<Reaction, TranslationKey>;

const PHRASE_KEYS = {
  hello: "reactionLayer.phrase.hello",
  goodLuck: "reactionLayer.phrase.goodLuck",
  wellPlayed: "reactionLayer.phrase.wellPlayed",
  thanks: "reactionLayer.phrase.thanks",
  letsPlay: "reactionLayer.phrase.letsPlay",
  oneMoment: "reactionLayer.phrase.oneMoment",
  goodGame: "reactionLayer.phrase.goodGame",
  oneMore: "reactionLayer.phrase.oneMore",
} as const satisfies Record<Phrase, TranslationKey>;

const PICTURES: Record<Reaction, () => number> = {
  "😂": () => require("../assets/images/reactions/laugh.webp") as number,
  "🔥": () => require("../assets/images/reactions/fire.webp") as number,
  "😤": () => require("../assets/images/reactions/frustrated.webp") as number,
  "👏": () => require("../assets/images/reactions/applause.webp") as number,
  "😱": () => require("../assets/images/reactions/shock.webp") as number,
  "🤡": () => require("../assets/images/reactions/clown.webp") as number,
  "💣": () => require("../assets/images/reactions/bomb.webp") as number,
  "👑": () => require("../assets/images/reactions/crown.webp") as number,
};

const isReaction = (glyph: string): glyph is Reaction => glyph in PICTURES;
const nameOf = (glyph: Reaction) => LABEL_KEYS[glyph].split(".").at(-1);

/** A reaction as it is sculpted; its glyph where a newer server knows one more, or the picture cannot be had. */
function ReactionPicture({ glyph, size }: { glyph: string; size: number }) {
  const { t } = useTranslation();
  const [missing, setMissing] = useState(false);
  if (!isReaction(glyph) || missing) return <Text style={{ fontSize: size * GLYPH, lineHeight: size }}>{glyph}</Text>;
  return (
    <Image
      testID={`picture-${nameOf(glyph)}`}
      accessibilityLabel={t(LABEL_KEYS[glyph])}
      source={PICTURES[glyph]()}
      resizeMode="contain"
      fadeDuration={0}
      onError={() => setMissing(true)}
      style={{ width: size, height: size }}
    />
  );
}

/** A glyph's letters in the picture's box. */
const GLYPH = 0.8;

/** Above the picker it flies out of; the gap itself carries no meaning. */
const EMOJI_Z = Layer.held + 1;

/** How long a reaction stays on screen as it rises. */
const RISE_MS = 1800;
const RISE_PX = -44;

/** Under the picker: someone else's words never cover a choice being made. */
const PHRASE_Z = Layer.hint;
const PHRASE_RISE = Spacing.slim;

/** The bubble's corner nearest its speaker is square. */
const SPEAKERS_CORNER = {
  bottom: { borderBottomLeftRadius: 0 },
  top: { borderTopRightRadius: 0 },
  left: { borderTopLeftRadius: 0 },
  right: { borderTopRightRadius: 0 },
} as const satisfies Record<FlyDirection, object>;

/** Where a reaction lands, its middle: on the cloth beside its sender's seat as this viewer sees the table, clear of the pile and of every hand. */
export const REACTION_ANCHOR: Record<FlyDirection, { left: DimensionValue; top: DimensionValue }> = {
  bottom: { left: "68%", top: "50%" },
  top:    { left: "36%", top: "33%" },
  left:   { left: "22%", top: "42%" },
  right:  { left: "78%", top: "42%" },
};

/** How far it comes from its sender, in points, and how it stands as it leaves them. */
const FLOWN: Record<FlyDirection, { x: number; y: number }> = {
  bottom: { x: -40, y: 70 },
  top:    { x: 60, y: -50 },
  left:   { x: -90, y: 0 },
  right:  { x: 90, y: 0 },
};
const FLOATING = { size: 64, room: 120, from: 0.4, tilt: 24 };

function FloatingReaction({ reaction, direction }: { reaction: TableEmoji; direction: FlyDirection }) {
  const reduceMotion = usePrefersReducedMotion();
  const mode = useRoomMode();
  const landed = useSharedValue(reduceMotion ? 1 : 0);
  const rise = useSharedValue(0);
  const opacity = useSharedValue(0);

  useEffect(() => {
    const appear = motionMs("shift", reduceMotion);
    opacity.value = withSequence(
      ReduceMotion.Never,
      withTiming(1, { duration: appear }),
      withTiming(1, { duration: (RISE_MS - appear) / 2 }),
      withTiming(0, { duration: (RISE_MS - appear) / 2 })
    );
    if (reduceMotion) return;
    landed.value = withSpring(1, { ...Motion.spring.land, reduceMotion: ReduceMotion.Never });
    rise.value = withDelay(appear, withTiming(RISE_PX, { duration: RISE_MS - appear, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.Never }), ReduceMotion.Never);
  }, [landed, opacity, reduceMotion, rise]);

  const { x, y } = FLOWN[direction];
  const aStyle = useAnimatedStyle(() => {
    const out = 1 - landed.value;
    return {
      transform: [
        { translateX: x * out },
        { translateY: y * out + rise.value },
        { rotate: `${FLOATING.tilt * out}deg` },
        { scale: 1 - (1 - FLOATING.from) * out },
      ],
      opacity: opacity.value,
    };
  });

  return (
    <Animated.View
      testID={`reaction-from-${reaction.fromSeat}`}
      style={[styles.floatingEmoji, REACTION_ANCHOR[direction], aStyle]}
    >
      <ReactionPicture glyph={reaction.emoji} size={FLOATING.size} />
      <Text numberOfLines={1} style={[styles.floatingEmojiName, { backgroundColor: Menu.dialog[mode] }]}>{reaction.username}</Text>
    </Animated.View>
  );
}

/** The table a phrase finds its place on. */
interface PhraseTable {
  layout: TableLayout;
  stage: TableStage;
  watching: boolean;
}

function FloatingPhrase({ said, direction, layout, stage, watching }: { said: TablePhrase; direction: FlyDirection } & PhraseTable) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const mode = useRoomMode();
  const y = useSharedValue(reduceMotion ? 0 : PHRASE_RISE);
  const opacity = useSharedValue(0);
  const words = t(PHRASE_KEYS[said.phrase]);

  // A live region that mounts with its words in it announces nothing.
  const [spoken, setSpoken] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSpoken(true), 0);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    const fade = motionMs("shift", reduceMotion);
    const timing = { duration: fade, reduceMotion: ReduceMotion.Never };
    opacity.value = withSequence(
      ReduceMotion.Never,
      withTiming(1, timing),
      withDelay(PHRASE_TTL_MS - 2 * fade, withTiming(0, timing), ReduceMotion.Never)
    );
    if (!reduceMotion) y.value = withTiming(0, timing);
  }, [opacity, reduceMotion, y]);

  const aStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: y.value }],
    opacity: opacity.value,
  }));

  const { room, across, down, named } = phrasePlace(layout, direction, stage, watching);
  const { fontSize, lineHeight, padX, padY } = phraseSet(layout.scale);
  return (
    <>
      <A11yStatus testID="phrase-status" label={spoken ? t("reactionLayer.phraseSpoken", { name: said.username, phrase: words }) : ""} />
      <Animated.View
        pointerEvents="none"
        {...a11yHidden()}
        style={[styles.phraseRoom, { left: room.x, top: room.y, width: room.w, height: room.h, alignItems: across, justifyContent: down }, aStyle]}
      >
        <View testID={`phrase-from-${said.fromSeat}`} style={[styles.phrase, SPEAKERS_CORNER[direction], { backgroundColor: Menu.dialog[mode], paddingHorizontal: padX, paddingVertical: padY }]}>
          {named && (
            <TableText numberOfLines={1} style={[styles.phraseName, { fontSize, lineHeight }]}>
              {said.username}
            </TableText>
          )}
          <TableText style={[styles.phraseWords, { fontSize, lineHeight }]}>{words}</TableText>
        </View>
      </Animated.View>
    </>
  );
}

/** Reads the reaction store itself, so a reaction re-renders this and nothing else. */
export function FloatingReactions({
  viewerSeat,
  playerCount,
  blocked,
  ...table
}: {
  viewerSeat: number;
  playerCount: number;
  /** The accounts the reader has blocked; nobody is shown while they are not known. */
  blocked: ReadonlySet<string> | undefined;
} & PhraseTable) {
  const reactions = useTableReactions();
  if (!blocked) return null;
  return (
    <>
      {reactions.filter((r) => !blocked.has(r.userId)).map((r) => {
        const direction = seatDirection(r.fromSeat, viewerSeat, playerCount);
        return r.phrase === undefined ? (
          <FloatingReaction key={r.id} reaction={r} direction={direction} />
        ) : (
          <FloatingPhrase key={r.id} said={r} direction={direction} {...table} />
        );
      })}
    </>
  );
}

const TRIGGER_TESTID = "reaction-trigger";
const PANEL_TESTID = "reaction-panel";
const reactionTestID = (glyph: Reaction) => `reaction-${nameOf(glyph)}`;

export function ReactionTrigger({ tray, size, scale }: { tray: RailTray } & KnobSize) {
  const { t } = useTranslation();
  return (
    <RailKnob testID={TRIGGER_TESTID} expanded={tray.open} disabled={tray.blocked} onPress={tray.toggle} a11yLabel={t("reactionLayer.triggerA11yLabel")} size={size} scale={scale}>
      <KnobGlyph name="chatbubble-ellipses-outline" knob={size} color={TableLook.ivory} />
    </RailKnob>
  );
}

/** Closes the tray on its own, unless a key or a screen reader is walking it. */
function useIdleClose(walked: boolean, onClose: () => void) {
  useEffect(() => {
    if (walked) return;
    let open = true;
    const id = setTimeout(async () => {
      // react-native-web answers yes to everyone.
      const read = Platform.OS !== "web" && (await AccessibilityInfo.isScreenReaderEnabled());
      if (open && !read) onClose();
    }, Reading.invite);
    return () => {
      open = false;
      clearTimeout(id);
    };
  }, [walked, onClose]);
}

const inRows = <T,>(all: readonly T[], each: number): T[][] => Array.from({ length: Math.ceil(all.length / each) }, (_, i) => all.slice(i * each, (i + 1) * each));

/** The pictures dealt onto the tray one after another. */
const DEAL = { apart: 26, takes: 200, below: 14, tilt: -14 };
const DEALT = DEAL.apart * (REACTIONS.length - 1) + DEAL.takes;

function Dealt({ clock, order, children }: { clock: SharedValue<number>; order: number; children: ReactNode }) {
  const style = useAnimatedStyle(() => {
    const t = Math.min(1, Math.max(0, (clock.value - order * DEAL.apart) / DEAL.takes));
    const k = eased(t, "back");
    return { opacity: Math.min(1, t * 3), transform: [{ translateY: (1 - k) * DEAL.below }, { rotate: `${(1 - k) * DEAL.tilt}deg` }, { scale: 0.6 + 0.4 * k }] };
  });
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** One key of the tray. A phrase stands on a slab of its own, a picture on the tray's. */
function TrayKey({ testID, label, plate = false, walk, onPress, children }: { testID: string; label: string; plate?: boolean; walk: { onFocus: () => void; onBlur: () => void }; onPress: () => void; children: ReactNode }) {
  const { sunk, sink } = useSink(SINK, plate ? 0 : SHRINK);
  return (
    <Pressable testID={testID} {...walk} onPressIn={sink.onPressIn} onPressOut={sink.onPressOut} onPress={onPress} style={styles.key} accessibilityRole="button" accessibilityLabel={label}>
      <Animated.View {...a11yHidden()} style={[styles.keyFill, sunk]}>
        {plate ? <Slab corner={Radius.md} style={[styles.keyFill, styles.plate]}>{children}</Slab> : children}
      </Animated.View>
    </Pressable>
  );
}
const SINK = 2;
const SHRINK = 0.1;

export function ReactionPanel({
  onSelect,
  onSay,
  onClose,
  right,
  top,
  width = TRAY.width,
  across = TRAY.across,
}: {
  onSelect: (emoji: Reaction) => void;
  onSay: (phrase: Phrase) => void;
  onClose: () => void;
} & TrayPlace) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const [walked, setWalked] = useState(false);
  const walk = { onFocus: () => setWalked(true), onBlur: () => setWalked(false) };
  useIdleClose(walked, onClose);
  useEscapeToClose(onClose);
  useBackToClose(onClose);
  useEffect(() => onFocusLeft(byTestId(PANEL_TESTID), byTestId(TRIGGER_TESTID), onClose), [onClose]);
  useEffect(() => {
    enterFocus(byTestId(reactionTestID(REACTIONS[0])));
    return () => restoreFocus([byTestId(TRIGGER_TESTID), HAND_STOP]);
  }, []);
  const clock = useOwnedValue(reduceMotion ? DEALT : 0);
  useEffect(() => {
    if (!reduceMotion) clock.set(withTiming(DEALT, { duration: DEALT, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
  }, [clock, reduceMotion]);
  return (
    <Animated.View
      testID={PANEL_TESTID}
      entering={reduceMotion ? undefined : SheetIn.above}
      style={[styles.panel, { right, top, minWidth: width }]}
      {...a11yDialog(t("reactionLayer.triggerA11yLabel"))}
    >
      <Slab style={styles.tray}>
        {inRows(REACTIONS, across).map((row, at) => (
          <View key={row[0]} style={styles.row}>
            {row.map((glyph, i) => (
              <TrayKey
                key={glyph}
                testID={reactionTestID(glyph)}
                label={t("reactionLayer.emojiA11yLabel", { emoji: t(LABEL_KEYS[glyph]) })}
                walk={walk}
                onPress={() => {
                  onSelect(glyph);
                  onClose();
                }}
              >
                <Dealt clock={clock} order={at * across + i}>
                  <ReactionPicture glyph={glyph} size={TRAY.picture} />
                </Dealt>
              </TrayKey>
            ))}
          </View>
        ))}
        {inRows(PHRASES, PHRASES_ACROSS).map((row) => (
          <View key={row[0]} style={styles.row}>
            {row.map((phrase) => {
              const words = t(PHRASE_KEYS[phrase]);
              return (
                <TrayKey
                  key={phrase}
                  testID={`phrase-${phrase}`}
                  label={words}
                  plate
                  walk={walk}
                  onPress={() => {
                    onSay(phrase);
                    onClose();
                  }}
                >
                  <TableText style={[styles.phraseBtnText, width < TRAY.width && styles.small]}>{inTwo(words)}</TableText>
                </TrayKey>
              );
            })}
          </View>
        ))}
      </Slab>
    </Animated.View>
  );
}

const PHRASES_ACROSS = 4;
const PHRASE_LEADING = 1.15;

const styles = StyleSheet.create({
  panel: { position: "absolute", zIndex: Layer.held },
  // The pictures come first to a reader and a keyboard, and stand nearest the knob.
  tray: { padding: TRAY.pad, gap: TRAY.gap },
  row: { flexDirection: "row", gap: TRAY.gap },
  key: { flexGrow: 1, minWidth: TRAY.key, height: TRAY.key },
  keyFill: { flex: 1, alignItems: "center", justifyContent: "center" },
  plate: { alignSelf: "stretch", paddingHorizontal: Spacing.xs },
  small: { fontSize: FontSize.xs },
  phraseBtnText: { fontFamily: Font.name, fontSize: FontSize.sm, lineHeight: FontSize.sm * PHRASE_LEADING, color: Enamel.slab.ink, textAlign: "center" },

  phraseRoom: { position: "absolute", zIndex: PHRASE_Z },
  phrase: {
    maxWidth: "100%",
    borderRadius: Radius.md,
    boxShadow: PanelEdge,
  },
  phraseName: { fontFamily: Font.name, color: Colors.accentText },
  phraseWords: { fontFamily: Font.name, color: Colors.text },

  floatingEmoji: {
    position: "absolute",
    width: FLOATING.room,
    marginLeft: -FLOATING.room / 2,
    marginTop: -FLOATING.size / 2,
    alignItems: "center",
    zIndex: EMOJI_Z,
  },
  floatingEmojiName: {
    fontFamily: Font.name,
    fontSize: FontSize.xs,
    color: Colors.text,
    maxWidth: "100%",
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xxs,
  },
});
