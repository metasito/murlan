import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSequence, withTiming } from "react-native-reanimated";
import { Layer, Motion } from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { A11yStatus, a11yGroup, a11yHidden, a11yVeiled } from "@/lib/a11y";
import { NoticeDot, NoticeText, TableNotice } from "../TableNotice";
import { NoticeTypeIcon } from "../noticeIcon";
import { mockupPx } from "../noticeModel";
import type { Float, FloatNote } from "../floatModel";


export type { Float };

/** Any width past the widest float, G2's toast: the slot only centres it. */
const FLOAT_SLOT = 440;
/** G2: the reject float's foot over GIOCA's top. */
const ABOVE_GIOCA = 8;
const PULSE_SCALE = 1.08;
const PULSE_DIM = 0.45;

/** GIOCA's top edge, up from the window's foot, and the table's edges it sits against. */
export type BesideGioca = { giocaTopFromBottom: number; left: number; right: number; mirrored: boolean };

export function PassFloat({ text, scale }: { text: string; scale: number }) {
  return (
    <TableNotice kind="passFloat" tone="neutral" scale={scale}>
      <NoticeText>{text}</NoticeText>
    </TableNotice>
  );
}

export function RejectFloat({ text, scale, mirrored = false }: { text: string; scale: number; mirrored?: boolean }) {
  return (
    <TableNotice kind="rejectFloat" tone="bad" scale={scale}>
      <NoticeDot />
      <NoticeText align={mirrored ? "left" : "right"}>{text}</NoticeText>
    </TableNotice>
  );
}

/** The exchange's ask, its foot at `bottom` up from the window's foot: just over the hand, where the winner's eyes are while choosing. */
export function GivePrompt({ text, x, bottom, scale, veiled, pulse = 0 }: { text: string; x: number; bottom: number; scale: number; veiled: boolean; pulse?: number }) {
  const slot = mockupPx(FLOAT_SLOT, scale);
  const reduceMotion = usePrefersReducedMotion();
  const beat = useSharedValue(1);
  const dim = useSharedValue(1);
  useEffect(() => {
    if (pulse === 0) return;
    const leg = Motion.duration.tap;
    if (reduceMotion) {
      dim.value = withSequence(withTiming(PULSE_DIM, { duration: leg }), withTiming(1, { duration: leg }), withTiming(PULSE_DIM, { duration: leg }), withTiming(1, { duration: leg }));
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
    <View testID="exchange-prompt" pointerEvents="none" {...a11yGroup(text)} {...a11yVeiled(veiled)} style={[styles.slot, { width: slot, left: x - slot / 2, bottom }]}>
      <Animated.View testID="exchange-prompt-pulse" {...a11yHidden()} style={beatStyle}>
        <TableNotice kind="passFloat" tone="neutral" scale={scale} still>
          <NoticeText>{text}</NoticeText>
        </TableNotice>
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

/** A notification the table says itself, under its pile where no seat is: its type's glyph, its title, its words. */
export function TableNoteFloat({ note, text, scale }: { note: FloatNote; text: string; scale: number }) {
  return (
    <TableNotice kind="tableNote" tone={note.type === "game_error" ? "bad" : "neutral"} scale={scale} hold={note.hold}>
      <NoticeTypeIcon type={note.type} />
      <View style={styles.lines}>
        <NoticeText strong runtime>{note.title}</NoticeText>
        <NoticeText runtime>{text}</NoticeText>
      </View>
    </TableNotice>
  );
}

/**
 * The table's one float: the pass and the error toast `at` its centre x and top edge, a refused play
 * `beside` GIOCA. A new `id` replaces the float standing and starts its own life, which ends on the UI
 * thread; the live region outlives every float, so each arrives as a change of text rather than as a node.
 */
export function FloatSlot({
  float,
  at,
  beside,
  between,
  scale,
  veiled,
}: {
  float: Float | null;
  at: { x: number; y: number };
  beside: BesideGioca;
  /** The strip between the pile's foot and the hand, which a note centres in. */
  between: { x: number; y: number; w: number; h: number };
  scale: number;
  veiled: boolean;
}) {
  const slot = mockupPx(FLOAT_SLOT, scale);
  const place =
    float?.kind === "reject"
      ? [styles.beside, { bottom: beside.giocaTopFromBottom +mockupPx(ABOVE_GIOCA, scale), left: beside.left, right: beside.right }, beside.mirrored && styles.mirrored]
      : float?.kind === "note"
        ? [styles.between, { left: between.x, width: between.w, top: between.y, height: between.h }]
        : [styles.slot, float?.kind === "toast" && styles.overBoard, { width: slot, left: at.x - slot / 2, top: at.y }];
  const spoken = float?.note ? `${float.note.title}. ${float.text}` : (float?.text ?? "");
  return (
    <>
      <A11yStatus testID="float-status" label={float?.live ? spoken : ""} veiled={veiled} nonce={float?.id} />
      {float && (
        <View pointerEvents="none" {...a11yHidden()} style={place}>
          {float.kind === "reject" ? (
            <RejectFloat key={float.id} text={float.text} scale={scale} mirrored={beside.mirrored} />
          ) : float.kind === "toast" ? (
            <ErrorToast key={float.id} text={float.text} scale={scale} />
          ) : float.note ? (
            <TableNoteFloat key={float.id} note={float.note} text={float.text} scale={scale} />
          ) : (
            <PassFloat key={float.id} text={float.text} scale={scale} />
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
  beside: { position: "absolute", alignItems: "flex-end", zIndex: Layer.hint },
  mirrored: { alignItems: "flex-start" },
});
