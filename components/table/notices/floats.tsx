import { useEffect, useState, useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";
import { Layer } from "@/lib/theme";
import { A11yStatus, a11yHidden } from "@/lib/a11y";
import { NoticeDot, NoticeText, TableNotice } from "../TableNotice";
import { NoticeIcon } from "../noticeIcon";
import type { Rect } from "@/components/tableLayout";
import { mockupPx, tableNoteKind } from "../noticeModel";
import { notificationGlyph } from "@/components/notificationGlyph";
import { refusalMs, refuses, type Float, type FloatNote } from "../floatModel";
import type { SelectionStore } from "../selection";

export type { Float };

/** Any width past the widest float, G2's toast: the slot only centres it. */
const FLOAT_SLOT = 440;

export function PassFloat({ text, scale }: { text: string; scale: number }) {
  return (
    <TableNotice kind="passFloat" tone="neutral" scale={scale}>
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

type Choice = Pick<SelectionStore, "get" | "subscribe">;

/** It ends where it began, and as soon as the cards it was said of are not the ones chosen. */
function Refusal({ text, scale, place, choice, onGone }: { text: string; scale: number; place: Rect; choice: Choice; onGone?: () => void }) {
  const [room] = useState(place);
  const [refused] = useState(() => choice.get().ids.join());
  const chosen = useSyncExternalStore(choice.subscribe, () => choice.get().ids.join());
  useEffect(() => {
    if (chosen !== refused) onGone?.();
  }, [chosen, refused, onGone]);
  return (
    <View pointerEvents="none" {...a11yHidden()} style={[styles.refusal, { left: room.x, top: room.y, width: room.w, height: room.h }]}>
      <RejectFloat text={text} scale={scale} room={room.w} onGone={onGone} />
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
  const { title } = note;
  const tone = note.type === "game_error" ? "bad" : "neutral";
  const glyph = <NoticeIcon name={notificationGlyph(note.type)} />;
  if (tableNoteKind(strip.h, scale) === "tableNoteRow")
    return (
      <TableNotice kind="tableNoteRow" tone={tone} scale={scale} hold={note.hold} room={strip.w} onGone={onGone}>
        {glyph}
        <NoticeText>
          {title !== null && <NoticeText strong>{`${title}  `}</NoticeText>}
          {text}
        </NoticeText>
      </TableNotice>
    );
  return (
    <TableNotice kind="tableNote" tone={tone} scale={scale} hold={note.hold} room={strip.w} onGone={onGone}>
      {glyph}
      <View style={styles.lines}>
        {title !== null && <NoticeText strong>{title}</NoticeText>}
        <NoticeText>{text}</NoticeText>
      </View>
    </TableNotice>
  );
}

/**
 * The table's one float: the pass and the error toast `at` its centre x and top edge, a refused move
 * in the `refusal`'s place where it has one. A new `id` replaces the float standing and starts its own life, which ends on the UI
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
  /** Where a refusal's words stand on a bare cloth; null over a play, where the key says them. */
  refusal: Rect | null;
  /** The viewer's chosen cards. */
  choice: Choice;
  /** The room a note centres in: `TableLayout.noteRoom`. */
  between: { x: number; y: number; w: number; h: number };
  /** The note has faded out, so the notification it says is done with. */
  onNoteGone?: () => void;
  /** The refusal has gone. */
  onSaid?: () => void;
  scale: number;
  veiled: boolean;
}) {
  const slot = mockupPx(FLOAT_SLOT, scale);
  const place =
    float?.kind === "note"
      ? [styles.between, { left: between.x, width: between.w, top: between.y, height: between.h }]
      : [styles.slot, float?.kind === "toast" && styles.overBoard, { width: slot, left: at.x - slot / 2, top: at.y }];
  const spoken = float?.note?.title ? `${float.note.title}. ${float.text}` : (float?.text ?? "");
  return (
    <>
      <A11yStatus testID="float-status" label={float?.live ? spoken : ""} veiled={veiled} nonce={float?.id} />
      {float && refusal && refuses(float) && <Refusal key={float.id} text={float.text} scale={scale} place={refusal} choice={choice} onGone={onSaid} />}
      {float && float.kind !== "reject" && !float.over && (
        <View pointerEvents="none" {...a11yHidden()} style={place}>
          {float.kind === "toast" ? (
            <ErrorToast key={float.id} text={float.text} scale={scale} />
          ) : float.note ? (
            <TableNoteFloat key={float.id} note={float.note} text={float.text} scale={scale} strip={between} onGone={onNoteGone} />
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
  refusal: { position: "absolute", alignItems: "center", justifyContent: "center", zIndex: Layer.hint },
});
