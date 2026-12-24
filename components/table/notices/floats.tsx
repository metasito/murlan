import { useEffect, useState, useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { cancelAnimation, ReduceMotion, useAnimatedStyle, useSharedValue, withSequence, withTiming } from "react-native-reanimated";
import { Layer, Motion } from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { A11yStatus, a11yGroup, a11yHidden, a11yVeiled } from "@/lib/a11y";
import { NoticeDot, NoticeText, TableNotice } from "../TableNotice";
import { NoticeIcon } from "../noticeIcon";
import { ClothWord } from "../clothWord";
import type { Rect, WordPlace } from "@/components/tableLayout";
import { mockupPx, tableNoteKind } from "../noticeModel";
import { notificationGlyph } from "@/components/notificationGlyph";
import { refusalMs, refuses, type Float, type FloatNote } from "../floatModel";
import type { SelectionStore } from "../selection";


export type { Float };

/** Any width past the widest float, G2's toast: the slot only centres it. */
const FLOAT_SLOT = 440;
/** How long a pass that closed the trick is read, before the winner is named in its place. */
const CLOSING_HOLD = 700;
const PULSE_SCALE = 1.08;
const PULSE_DIM = 0.45;

export function PassFloat({ text, scale, closes = false, onGone }: { text: string; scale: number; closes?: boolean; onGone?: () => void }) {
  return (
    <TableNotice kind="passFloat" tone="neutral" scale={scale} hold={closes ? CLOSING_HOLD : undefined} onGone={onGone}>
      <NoticeText>{text}</NoticeText>
    </TableNotice>
  );
}

export function RejectFloat({ text, scale, room, onGone }: { text: string; scale: number; room: number; onGone?: () => void }) {
  return (
    <TableNotice kind="rejectFloat" tone="bad" scale={scale} room={room} hold={refusalMs(text)} onGone={onGone}>
      <NoticeDot />
      <NoticeText>{text}</NoticeText>
    </TableNotice>
  );
}

/** Where a refusal's words stand (`TableLayout.refusal`): in the middle of its room, or from the room's top at its outer edge. */
export type RefusalPlace = { room: Rect; centred: boolean };

type Choice = Pick<SelectionStore, "get" | "subscribe">;

/** It ends where it began, and as soon as the cards it was said of are not the ones chosen. */
function Refusal({ text, scale, place, choice, onGone }: { text: string; scale: number; place: RefusalPlace; choice: Choice; onGone?: () => void }) {
  const [{ room, centred }] = useState(place);
  const [refused] = useState(() => choice.get().ids.join());
  const chosen = useSyncExternalStore(choice.subscribe, () => choice.get().ids.join());
  useEffect(() => {
    if (chosen !== refused) onGone?.();
  }, [chosen, refused, onGone]);
  return (
    <View pointerEvents="none" {...a11yHidden()} style={[styles.refusal, centred && styles.centred, { left: room.x, top: room.y, width: room.w, height: room.h }]}>
      <RejectFloat text={text} scale={scale} room={room.w} onGone={onGone} />
    </View>
  );
}

/** The exchange's ask, in the words that call a turn and in their place: a name too long for the `room` is cut at its end. */
export function GivePrompt({ text, at, room, scale, veiled, pulse = 0 }: { text: string; at: WordPlace; room: number; scale: number; veiled: boolean; pulse?: number }) {
  const reduceMotion = usePrefersReducedMotion();
  const beat = useSharedValue(1);
  const dim = useSharedValue(1);
  useEffect(() => {
    if (pulse === 0) return;
    const leg = Motion.duration.tap;
    if (reduceMotion) {
      dim.value = withSequence(ReduceMotion.Never, withTiming(PULSE_DIM, { duration: leg }), withTiming(1, { duration: leg }), withTiming(PULSE_DIM, { duration: leg }), withTiming(1, { duration: leg }));
    } else {
      beat.value = withSequence(withTiming(PULSE_SCALE, { duration: leg }), withTiming(1, { duration: leg }), withTiming(PULSE_SCALE, { duration: leg }), withTiming(1, { duration: leg }));
    }
    return () => {
      cancelAnimation(beat);
      cancelAnimation(dim);
    };
  }, [pulse, reduceMotion, beat, dim]);
  const beatStyle = useAnimatedStyle(() => ({ opacity: dim.value, transform: [{ scale: beat.value }] }));
  return (
    <View testID="exchange-prompt" pointerEvents="none" {...a11yGroup(text)} {...a11yVeiled(veiled)} style={[styles.slot, { width: room, height: at.h, left: at.centreX - room / 2, top: at.y }]}>
      <Animated.View testID="exchange-prompt-pulse" {...a11yHidden()} style={beatStyle}>
        <ClothWord mine numberOfLines={1} scale={scale} height={at.h}>
          {text}
        </ClothWord>
      </Animated.View>
    </View>
  );
}

export function ErrorToast({ text, scale }: { text: string; scale: number }) {
  return (
    <TableNotice kind="errorToast" tone="bad" scale={scale}>
      <NoticeDot />
      <NoticeText>{text}</NoticeText>
    </TableNotice>
  );
}

/**
 * A notification the table says itself, where no seat is: its type's glyph, its title, its words. `strip` is
 * the room it is given, which picks title over words or one row.
 */
export function TableNoteFloat({
  note,
  text,
  scale,
  strip,
  onGone,
}: {
  note: FloatNote;
  text: string;
  scale: number;
  strip: { w: number; h: number };
  onGone?: () => void;
}) {
  const tone = note.type === "game_error" ? "bad" : "neutral";
  const glyph = <NoticeIcon name={notificationGlyph(note.type)} />;
  if (tableNoteKind(strip.h, scale) === "tableNoteRow")
    return (
      <TableNotice kind="tableNoteRow" tone={tone} scale={scale} hold={note.hold} room={strip.w} onGone={onGone}>
        {glyph}
        <NoticeText>
          <NoticeText strong>{note.title}</NoticeText>
          {`  ${text}`}
        </NoticeText>
      </TableNotice>
    );
  return (
    <TableNotice kind="tableNote" tone={tone} scale={scale} hold={note.hold} onGone={onGone}>
      {glyph}
      <View style={styles.lines}>
        <NoticeText strong>{note.title}</NoticeText>
        <NoticeText>{text}</NoticeText>
      </View>
    </TableNotice>
  );
}

/**
 * The table's one float: the pass and the error toast `at` its centre x and top edge, a refused move
 * in the `refusal`'s place. A new `id` replaces the float standing and starts its own life, which ends on the UI
 * thread; the live region outlives every float, so each arrives as a change of text rather than as a node.
 */
export function FloatSlot({
  float,
  at,
  refusal,
  choice,
  between,
  onNoteGone,
  onSaid,
  scale,
  veiled,
}: {
  float: Float | null;
  at: { x: number; y: number };
  refusal: RefusalPlace;
  /** The viewer's chosen cards. */
  choice: Choice;
  /** The room a note centres in: `TableLayout.noteRoom`. */
  between: { x: number; y: number; w: number; h: number };
  /** The note has faded out, so the notification it says is done with. */
  onNoteGone?: () => void;
  /** The refusal has gone, or the pass that closed the trick has faded out. */
  onSaid?: () => void;
  scale: number;
  veiled: boolean;
}) {
  const slot = mockupPx(FLOAT_SLOT, scale);
  const place =
    float?.kind === "note"
      ? [styles.between, { left: between.x, width: between.w, top: between.y, height: between.h }]
      : [styles.slot, float?.kind === "toast" && styles.overBoard, { width: slot, left: at.x - slot / 2, top: at.y }];
  const spoken = float?.note ? `${float.note.title}. ${float.text}` : (float?.text ?? "");
  return (
    <>
      <A11yStatus testID="float-status" label={float?.live ? spoken : ""} veiled={veiled} nonce={float?.id} />
      {float && refuses(float) && <Refusal key={float.id} text={float.text} scale={scale} place={refusal} choice={choice} onGone={onSaid} />}
      {float && float.kind !== "reject" && (
        <View pointerEvents="none" {...a11yHidden()} style={place}>
          {float.kind === "toast" ? (
            <ErrorToast key={float.id} text={float.text} scale={scale} />
          ) : float.note ? (
            <TableNoteFloat key={float.id} note={float.note} text={float.text} scale={scale} strip={between} onGone={onNoteGone} />
          ) : (
            <PassFloat key={float.id} text={float.text} scale={scale} closes={float.closes} onGone={float.closes ? onSaid : undefined} />
          )}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  slot: { position: "absolute", alignItems: "center", zIndex: Layer.moment },
  /** A refusal can answer the end-of-match board's own vote, so it floats over the board. */
  overBoard: { zIndex: Layer.hint },
  lines: { flexShrink: 1 },
  /** Over the hand, which a note taller than the strip reaches into. */
  between: { position: "absolute", alignItems: "center", justifyContent: "center", zIndex: Layer.hint },
  refusal: { position: "absolute", alignItems: "flex-end", zIndex: Layer.hint },
  centred: { alignItems: "center", justifyContent: "center" },
});
