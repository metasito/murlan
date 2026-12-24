// Emoji reactions and ready-made phrases for the online table.
//
// Split into three pieces because they render in three different places: the
// trigger is the key at the table's top right, the tray opens under it, and the
// emojis and phrases themselves show by their sender's seat. The <GameTable> slots (`railExtra`,
// `overlays`) keep each one where it belongs.

import React, { useEffect, useState } from "react";
import { AccessibilityInfo, Platform, Text, StyleSheet, Pressable, View, type DimensionValue } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  withSequence,
  withSpring,
  Easing,
  ReduceMotion,
} from "react-native-reanimated";
import { Colors, Font, FontSize, Layer, Menu, Motion, motionMs, PanelEdge, Radius, Reading, Spacing, TableLook, TOUCH_TARGET_MIN } from "@/lib/theme";
import { useRoomMode } from "@/components/roomMode";
import { SheetIn } from "@/components/sheetMotion";
import { seatDirection, type FlyDirection } from "@/components/seatLayout";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { phrasePlace, phraseSet } from "@/components/phrasePlaces";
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

/** Above the picker it flies out of; the gap itself carries no meaning. */
const EMOJI_Z = Layer.held + 1;

/** How long a reaction stays on screen as it rises. */
const RISE_MS = 1800;
const RISE_PX = -80;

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

/** Just inside the sender's own edge of the felt, as this viewer sees the table. */
export const REACTION_ANCHOR: Record<FlyDirection, { left: DimensionValue; top: DimensionValue }> = {
  bottom: { left: "50%", top: "60%" },
  top:    { left: "50%", top: "20%" },
  left:   { left: "15%", top: "45%" },
  right:  { left: "80%", top: "45%" },
};

function FloatingReaction({ reaction, direction }: { reaction: TableEmoji; direction: FlyDirection }) {
  const reduceMotion = usePrefersReducedMotion();
  const mode = useRoomMode();
  const y = useSharedValue(reduceMotion ? 0 : Spacing.md);
  const opacity = useSharedValue(0);

  useEffect(() => {
    const appear = motionMs("shift", reduceMotion);
    opacity.value = withSequence(
      ReduceMotion.Never,
      withTiming(1, { duration: appear }),
      withTiming(0, { duration: RISE_MS - appear })
    );
    if (reduceMotion) return;
    y.value = withSequence(
      ReduceMotion.Never,
      withSpring(0, Motion.spring.land),
      withTiming(RISE_PX, { duration: RISE_MS - appear, easing: Easing.out(Easing.quad) })
    );
  }, [opacity, reduceMotion, y]);

  const aStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: y.value }],
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      testID={`reaction-from-${reaction.fromSeat}`}
      style={[styles.floatingEmoji, REACTION_ANCHOR[direction], aStyle]}
    >
      <Text style={styles.floatingEmojiText}>{reaction.emoji}</Text>
      <Text style={[styles.floatingEmojiName, { backgroundColor: Menu.dialog[mode] }]}>{reaction.username}</Text>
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
const reactionTestID = (glyph: Reaction) => `reaction-${LABEL_KEYS[glyph].split(".").at(-1)}`;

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

const PHRASE_ROWS = [PHRASES.slice(0, PHRASES.length / 2), PHRASES.slice(PHRASES.length / 2)];

export function ReactionPanel({
  onSelect,
  onSay,
  onClose,
  right,
  top,
}: {
  onSelect: (emoji: Reaction) => void;
  onSay: (phrase: Phrase) => void;
  onClose: () => void;
  /** Under the trigger this tray belongs to: distances from the window's right and top edges. */
  right: number;
  top: number;
}) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const mode = useRoomMode();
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
  const emojis = (
    <View style={styles.row}>
      {REACTIONS.map((glyph) => (
        <Pressable
          key={glyph}
          testID={reactionTestID(glyph)}
          {...walk}
          onPress={() => {
            onSelect(glyph);
            onClose();
          }}
          style={({ pressed }) => [styles.emojiBtn, pressed && styles.emojiBtnPressed]}
          accessibilityRole="button"
          accessibilityLabel={t("reactionLayer.emojiA11yLabel", { emoji: t(LABEL_KEYS[glyph]) })}
        >
          <Text style={styles.emojiBtnText} {...a11yHidden()}>{glyph}</Text>
        </Pressable>
      ))}
    </View>
  );
  return (
    <Animated.View
      testID={PANEL_TESTID}
      entering={reduceMotion ? undefined : SheetIn.above}
      style={[styles.panel, { right, top, backgroundColor: Menu.dialog[mode] }]}
      {...a11yDialog(t("reactionLayer.triggerA11yLabel"))}
    >
      {emojis}
      <View style={styles.phrases}>
        {PHRASE_ROWS.map((row) => (
          <View key={row[0]} style={styles.row}>
            {row.map((phrase) => (
              <Pressable
                key={phrase}
                testID={`phrase-${phrase}`}
                {...walk}
                onPress={() => {
                  onSay(phrase);
                  onClose();
                }}
                style={({ pressed }) => [styles.phraseBtn, pressed && styles.emojiBtnPressed]}
                accessibilityRole="button"
              >
                <TableText style={styles.phraseBtnText}>{t(PHRASE_KEYS[phrase])}</TableText>
              </Pressable>
            ))}
          </View>
        ))}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  panel: {
    position: "absolute",
    borderRadius: Radius.lg,
    boxShadow: PanelEdge,
    // The emojis come first to a reader and a keyboard, and stand nearest the knob.
    flexDirection: "column",
    padding: Spacing.sm,
    gap: Spacing.xs,
    width: REACTIONS.length * TOUCH_TARGET_MIN + (REACTIONS.length - 1) * Spacing.xxs + 2 * Spacing.sm + 2,
    zIndex: Layer.held,
  },
  row: { flexDirection: "row", gap: Spacing.xxs },
  phrases: { gap: Spacing.xxs },
  phraseBtn: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    paddingHorizontal: Spacing.xs,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.md,
    backgroundColor: Menu.well,
  },
  phraseBtnText: { fontFamily: Font.name, fontSize: FontSize.sm, color: Colors.text, textAlign: "center" },
  emojiBtn: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.sm,
  },
  // Colour, not scale: the "glyph" here is text, and scaling it resamples it.
  emojiBtnPressed: { backgroundColor: Colors.fillStrong },
  emojiBtnText: { fontSize: FontSize.xl },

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
    alignItems: "center",
    zIndex: EMOJI_Z,
  },
  floatingEmojiText: { fontSize: FontSize.hero },
  floatingEmojiName: {
    fontFamily: Font.name,
    fontSize: FontSize.xs,
    color: Colors.text,
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xxs,
  },
});
