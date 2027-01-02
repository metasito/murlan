// Emoji reactions and ready-made phrases for the online table.
//
// Split into three pieces because they render in three different places: the
// trigger is the key at the table's top right, the tray opens under it, and the
// emojis and phrases themselves show by their sender's seat. The <GameTable> slots (`railExtra`,
// `overlays`) keep each one where it belongs.

import React, { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, Platform, Text, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  withSequence,
  Easing,
  ReduceMotion,
  type SharedValue,
} from "react-native-reanimated";
import { Enamel, Font, FontSize, Layer, Motion, motionMs, Radius, Reading, Spacing, TableLook, withAlpha } from "@/lib/theme";
import { clamp01, eased } from "@/lib/timeline/easing";
import { fetchPictures } from "@/lib/pictures";
import { Picture } from "@/components/parts/Picture";
import { useSink } from "@/components/parts/press";
import { Slab } from "@/components/parts/Slab";
import { seatDirection, type FlyDirection } from "@/components/seatLayout";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { PHRASE_TAIL, phrasePadX, phrasePlace, reactionPlace } from "@/components/phrasePlaces";
import { phraseSet } from "@/components/phraseSet";
import { inRows, inTwo, PHRASE_ROWS, TRAY, trayPlace } from "@/components/trayPlace";
import type { Rect, TableLayout, TableStage } from "@/components/tableLayout";
import { OWN_PHRASE_MS, PHRASE_TTL_MS, useTableReactions, type TableEmoji, type TablePhrase } from "@/lib/reactions";
import { REACTIONS, type Phrase, type Reaction } from "@/shared/reactions";
import { useTranslation, type TranslationKey } from "@/lib/i18n";
import { a11yDialog, a11yHidden, A11yArriving } from "@/lib/a11y";
import { byTestId, enterFocus, onFocusLeft, restoreFocus } from "@/lib/focus";
import type { RailTray } from "@/components/GameTable";
import type { Stands } from "@/components/table/roundPodium";
import { saidByFigure } from "@/components/table/saidActs";
import { RailKnob, type KnobSize } from "@/components/table/chrome";
import { TableText } from "@/components/table/TableText";
import { useEscapeToClose } from "@/components/table/useDismissKeys";
import { useBackToClose } from "@/lib/useBackGuard";
import { HAND_STOP } from "@/components/table/useTableKeys";
import { KnobGlyph } from "@/components/table/knobGlyph";
import { boxStyle } from "@/components/boxStyle";
import { evenly } from "@/lib/evenly";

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
function ReactionPicture({ glyph, size, label }: { glyph: string; size: number; label?: string }) {
  const { t } = useTranslation();
  const plain = <Text {...(isReaction(glyph) && a11yHidden())} style={[isReaction(glyph) && styles.instead, { fontSize: size * GLYPH, lineHeight: size }]}>{glyph}</Text>;
  if (!isReaction(glyph)) return plain;
  return (
    <Picture
      testID={`picture-${nameOf(glyph)}`}
      accessibilityLabel={label ?? t(LABEL_KEYS[glyph])}
      source={PICTURES[glyph]()}
      instead={plain}
      resizeMode="contain"
      style={{ width: size, height: size }}
    />
  );
}

/** A glyph's letters in the picture's box. */
const GLYPH = 0.8;

/** Above the picker it was picked from; the gap itself carries no meaning. */
const EMOJI_Z = Layer.held + 1;

/** Under the picker: someone else's words never cover a choice being made. */
const PHRASE_Z = Layer.hint;
const PHRASE_RISE = Spacing.slim;

/** A bubble's tail: a square on its corner, half of it out of the bubble. */
const TAIL = PHRASE_TAIL * Math.SQRT2;
const TAIL_AT = {
  left: { left: -PHRASE_TAIL },
  right: { right: -PHRASE_TAIL },
} as const;

/** How a reaction pops up at its sender, stands and is gone, in ms, and how small and how far turned it starts. */
const POP = { comes: 280, stands: 1500, goes: 180, scale: 0.3, tilt: -16 };
const POPPED = POP.comes + POP.stands + POP.goes;

function FloatingReaction({ reaction, direction, layout, stage, stand }: { reaction: TableEmoji; direction: FlyDirection; stand?: Rect } & PhraseTable) {
  const { t } = useTranslation();
  const still = usePrefersReducedMotion();
  // It stays where it popped up, and goes when the table turns to another screen: following would land it before its sender has.
  const [{ at, x, y, size, named, from }] = useState(() => ({ at: stage, ...reactionPlace(layout, direction, stage, stand) }));
  const clock = useOwnedValue(0);
  useEffect(() => {
    clock.set(withTiming(POPPED, { duration: POPPED, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
  }, [clock]);
  const popping = useAnimatedStyle(() => {
    const come = Math.min(1, clock.value / POP.comes);
    const gone = Math.max(0, (clock.value - POP.comes - POP.stands) / POP.goes);
    const opacity = Math.min(1, come * 3) * (1 - gone);
    if (still) return { opacity };
    const out = 1 - eased(come, "back");
    return {
      opacity,
      transform: [{ translateX: from.x * size * out }, { translateY: from.y * size * out }, { rotate: `${POP.tilt * out}deg` }, ...evenly((1 - (1 - POP.scale) * out) * (1 - (1 - POP.scale) * gone))],
    };
  });
  const glyph = reaction.emoji;
  const label = t("reactionLayer.phraseSpoken", { name: reaction.username, phrase: isReaction(glyph) ? t(LABEL_KEYS[glyph]) : glyph });
  if (at !== stage) return null;
  return (
    <>
      <A11yArriving testID="reaction-status" label={label} />
      <Animated.View testID={`reaction-from-${reaction.fromSeat}`} pointerEvents="none" style={[styles.reaction, { left: x, top: y, width: size, height: size }, popping]}>
        <ReactionPicture glyph={glyph} size={size} label={label} />
        {named && (
          <TableText numberOfLines={1} style={[styles.sender, { width: size * SENDER_W }, { top: size, left: (size * (1 - SENDER_W)) / 2, textAlign: "center" }]}>
            {reaction.username}
          </TableText>
        )}
      </Animated.View>
    </>
  );
}
/** The room a sender's name has, in shares of the picture's width. */
const SENDER_W = 2.2;

/** A reaction its sender's own figure makes with its face, or the picture of it where none does. */
function Reacted({ reaction, ...rest }: Parameters<typeof FloatingReaction>[0]) {
  const { t } = useTranslation();
  const { emoji: glyph, fromSeat, username } = reaction;
  const [says] = useState(() => (rest.stage === "play" ? saidByFigure(fromSeat, glyph) : null));
  useEffect(() => says?.(), [says]);
  if (!says || !isReaction(glyph)) return <FloatingReaction reaction={reaction} {...rest} />;
  return <A11yArriving testID="reaction-status" label={t("reactionLayer.phraseSpoken", { name: username, phrase: t(LABEL_KEYS[glyph]) })} />;
}

/** The table a phrase or a reaction finds its place on. */
interface PhraseTable {
  layout: TableLayout;
  stage: TableStage;
  watching: boolean;
}

function FloatingPhrase({ said, direction, layout, stage, watching }: { said: TablePhrase; direction: FlyDirection } & PhraseTable) {
  const { t, locale } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const y = useSharedValue(reduceMotion ? 0 : PHRASE_RISE);
  const opacity = useSharedValue(0);
  const words = t(PHRASE_KEYS[said.phrase]);
  const lasts = direction === "bottom" && !watching ? OWN_PHRASE_MS : PHRASE_TTL_MS;

  useEffect(() => {
    const fade = motionMs("shift", reduceMotion);
    const timing = { duration: fade, reduceMotion: ReduceMotion.Never };
    opacity.value = withSequence(
      ReduceMotion.Never,
      withTiming(1, timing),
      withDelay(lasts - 2 * fade, withTiming(0, timing), ReduceMotion.Never)
    );
    if (!reduceMotion) y.value = withTiming(0, timing);
  }, [opacity, reduceMotion, y, lasts]);

  const aStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: y.value }],
    opacity: opacity.value,
  }));

  const place = phrasePlace(layout, direction, stage);
  const { room, across, down, named, tail, padY, grows } = place;
  const { fontSize, lineHeight, name } = phraseSet(layout.scale);
  const padX = grows === 1 ? phrasePadX(place, fontSize, locale, words) : place.padX;
  return (
    <>
      <A11yArriving testID="phrase-status" label={t("reactionLayer.phraseSpoken", { name: said.username, phrase: words })} />
      <Animated.View
        pointerEvents="none"
        {...a11yHidden()}
        style={[styles.phraseRoom, { ...boxStyle(room), alignItems: across, justifyContent: down }, aStyle]}
      >
        <Slab of="ivory" testID={`phrase-from-${said.fromSeat}`} corner={Radius.md} style={[styles.phrase, { paddingHorizontal: padX, paddingVertical: padY }]}>
          {tail && <View style={[styles.tailSide, TAIL_AT[tail]]}><View style={styles.tail} /></View>}
          {named && (
            <TableText grows={grows} numberOfLines={1} style={[styles.phraseName, { fontSize: name.fontSize, lineHeight: name.lineHeight }]}>
              {said.username}
            </TableText>
          )}
          <TableText grows={grows} style={[styles.phraseWords, { fontSize, lineHeight }]}>{words}</TableText>
        </Slab>
      </Animated.View>
    </>
  );
}

/** Reads the reaction store itself, so a reaction re-renders this and nothing else. */
export function FloatingReactions({
  viewerSeat,
  playerCount,
  blocked,
  hidden = false,
  stands,
  ...table
}: {
  viewerSeat: number;
  playerCount: number;
  /** The accounts the reader has blocked; nobody is shown while they are not known. */
  blocked: ReadonlySet<string> | undefined;
  /** Nobody but the reader themselves is shown. */
  hidden?: boolean;
  /** Each side's player on the round's podium, while they stand there. */
  stands?: Stands;
} & PhraseTable) {
  const reactions = useTableReactions();
  // A reaction is gone in two seconds: its picture has to be here before it is.
  useEffect(() => fetchPictures(Object.values(PICTURES).map((picture) => picture())), []);
  if (!blocked) return null;
  return (
    <>
      {reactions.filter((r) => !blocked.has(r.userId) && !(hidden && (table.watching || r.fromSeat !== viewerSeat))).map((r) => {
        const direction = seatDirection(r.fromSeat, viewerSeat, playerCount);
        return r.phrase === undefined ? (
          <Reacted key={r.id} reaction={r} direction={direction} stand={stands?.[direction]} {...table} />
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

/** The pictures dealt onto the tray one after another. */
const DEAL = { apart: 26, takes: 200, below: 14, tilt: -14 };
const DEALT = DEAL.apart * (REACTIONS.length - 1) + DEAL.takes;

function Dealt({ clock, order, children }: { clock: SharedValue<number>; order: number; children: ReactNode }) {
  const style = useAnimatedStyle(() => {
    const t = clamp01((clock.value - order * DEAL.apart) / DEAL.takes);
    const k = eased(t, "back");
    return { opacity: Math.min(1, t * 3), transform: [{ translateY: (1 - k) * DEAL.below }, { rotate: `${(1 - k) * DEAL.tilt}deg` }, ...evenly(0.6 + 0.4 * k)] };
  });
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** One key of the tray, as wide as its column. A phrase stands on a slab of its own, a picture on the tray's. */
function TrayKey({ testID, label, w, k, plate = false, walk, onPress, children }: { testID: string; label: string; w: number; k: number; plate?: boolean; walk: { onFocus: () => void; onBlur: () => void }; onPress: () => void; children: ReactNode }) {
  const { sunk, sink } = useSink(SINK, plate ? 0 : SHRINK);
  return (
    <Pressable testID={testID} {...walk} onPressIn={sink.onPressIn} onPressOut={sink.onPressOut} onPress={onPress} style={{ width: w, height: TRAY.key * k, paddingVertical: (TRAY.apart * k) / 2 }} accessibilityRole="button" accessibilityLabel={label}>
      <Animated.View {...a11yHidden()} style={[styles.keyFill, sunk]}>
        {plate ? <Slab k={k} corner={Radius.md} style={[styles.keyFill, styles.plate]}>{children}</Slab> : children}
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
  layout,
}: {
  onSelect: (emoji: Reaction) => void;
  onSay: (phrase: Phrase) => void;
  onClose: () => void;
  layout: TableLayout;
}) {
  const { t, locale } = useTranslation();
  const { box, keyAt, k, columns, fontSize, broken, air } = trayPlace(layout, locale);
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
  // Out of its own key, which stands over its right end or beside it.
  const grows = useAnimatedStyle(() => {
    const grown = eased(clamp01(clock.value / GROWS), "out");
    return { opacity: Math.min(1, 3 * grown), transform: [...evenly(GROWS_FROM + (1 - GROWS_FROM) * grown)] };
  });
  const phraseKey = (phrase: Phrase, at: number) => {
    const words = t(PHRASE_KEYS[phrase]);
    return (
      <TrayKey
        key={phrase}
        testID={`phrase-${phrase}`}
        label={words}
        w={columns[at]}
        k={k}
        plate
        walk={walk}
        onPress={() => {
          onSay(phrase);
          onClose();
        }}
      >
        <TableText style={[styles.phraseBtnText, { fontSize, lineHeight: fontSize * PHRASE_LEADING }]}>{broken ? inTwo(words) : words}</TableText>
      </TrayKey>
    );
  };
  return (
    <>
      <View testID="reaction-tray-outside" {...a11yHidden()} onStartShouldSetResponder={() => true} onResponderRelease={onClose} style={[styles.outside, { top: layout.chipsBottom, height: layout.handZone.y - layout.chipsBottom }]} />
      <Animated.View testID={PANEL_TESTID} style={[styles.panel, { right: layout.window.width - box.x - box.w, top: box.y, transformOrigin: [keyAt, 0, 0] }, grows]} {...a11yDialog(t("reactionLayer.triggerA11yLabel"))}>
        <Slab k={k} style={[styles.tray, { padding: air.pad * k, gap: air.gap * k }]}>
          <View>
            {inRows(REACTIONS, TRAY.across).map((row, at) => (
              <View key={row[0]} style={[styles.row, { gap: air.gap * k }]}>
                {row.map((glyph, i) => (
                  <TrayKey
                    key={glyph}
                    testID={reactionTestID(glyph)}
                    label={t("reactionLayer.emojiA11yLabel", { emoji: t(LABEL_KEYS[glyph]) })}
                    w={TRAY.key * k}
                    k={k}
                    walk={walk}
                    onPress={() => {
                      onSelect(glyph);
                      onClose();
                    }}
                  >
                    <Dealt clock={clock} order={at * TRAY.across + i}>
                      <ReactionPicture glyph={glyph} size={TRAY.picture * k} />
                    </Dealt>
                  </TrayKey>
                ))}
              </View>
            ))}
          </View>
          <View>
            {PHRASE_ROWS.map((row) => (
              <View key={row[0]} style={[styles.row, { gap: air.gap * k }]}>{row.map(phraseKey)}</View>
            ))}
          </View>
        </Slab>
      </Animated.View>
    </>
  );
}

const PHRASE_LEADING = 1.15;
/** How long the tray takes to stand, and how small it leaves its key. */
const GROWS = Motion.duration.shift;
const GROWS_FROM = 0.8;

const styles = StyleSheet.create({
  panel: { position: "absolute", zIndex: Layer.held },
  outside: { position: "absolute", left: 0, right: 0, zIndex: Layer.held },
  // The pictures come first to a reader and a keyboard, and stand at the key's side.
  tray: { flexDirection: "row-reverse" },
  row: { flexDirection: "row" },
  keyFill: { flex: 1, alignItems: "center", justifyContent: "center" },
  plate: { alignSelf: "stretch" },
  phraseBtnText: { fontFamily: Font.name, color: Enamel.slab.ink, textAlign: "center" },

  instead: { position: "absolute" },
  phraseRoom: { position: "absolute", zIndex: PHRASE_Z },
  phrase: { maxWidth: "100%" },
  /** Its middle by its own height: of `top: 50%` a phone takes the half of what is inside the padding. */
  tailSide: { position: "absolute", top: 0, bottom: 0, width: 2 * PHRASE_TAIL, alignItems: "center", justifyContent: "center" },
  tail: { width: TAIL, height: TAIL, backgroundColor: TableLook.ivory, transform: [{ rotate: "45deg" }] },
  phraseName: { flexShrink: 1, fontFamily: Font.name, color: withAlpha(Enamel.ivory.ink, 0.7) },
  phraseWords: { fontFamily: Font.name, color: Enamel.ivory.ink },

  reaction: { position: "absolute", zIndex: EMOJI_Z },
  sender: { position: "absolute", fontSize: FontSize.xs, fontFamily: Font.tableBold, color: TableLook.ivory },
});
