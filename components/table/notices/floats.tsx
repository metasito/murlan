import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
import { PixelRatio, StyleSheet, View } from "react-native";
import { Layer } from "@/lib/theme";
import { A11yStatus, a11yHidden } from "@/lib/a11y";
import { NoticeDot, NoticeText, TableNotice } from "../TableNotice";
import { NoticeIcon } from "../noticeIcon";
import type { Rect } from "@/components/tableLayout";
import { useTranslation } from "@/lib/i18n";
import { mockupPx } from "../noticeModel";
import { AFTER_TITLE, setNote, type NoteSet } from "../noteSet";
import { notificationGlyph } from "@/components/notificationGlyph";
import { refusalMs, refuses, type Float, type FloatNote } from "../floatModel";
import type { SelectionStore } from "../selection";

export type { Float };
type NoteRooms = readonly [Rect, ...Rect[]];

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

/** A refusal is answered, wherever it is said, as soon as the cards it was said of are not the ones chosen. */
function WhileChosen({ choice, onChanged }: { choice: Choice; onChanged?: () => void }) {
  const [refused] = useState(() => choice.get().ids.join());
  const chosen = useSyncExternalStore(choice.subscribe, () => choice.get().ids.join());
  useEffect(() => {
    if (chosen !== refused) onChanged?.();
  }, [chosen, refused, onChanged]);
  return null;
}

/** It ends where it began. */
function Refusal({ text, scale, place, onGone }: { text: string; scale: number; place: Rect; onGone?: () => void }) {
  const [room] = useState(place);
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

/** A notification the table says itself, where no seat is: its type's glyph, its title, its words, set as `setNote` finds them room. */
export function TableNoteFloat({
  note,
  set: { kind, room, lines, fontSize, lineHeight },
  scale,
  onGone,
}: {
  note: FloatNote;
  set: NoteSet;
  scale: number;
  onGone?: () => void;
}) {
  const size = kind === "tableNoteRow" ? { fontSize, lineHeight } : undefined;
  return (
    <TableNotice kind={kind} tone={note.type === "game_error" ? "bad" : "neutral"} scale={scale} hold={note.hold} room={room.w} onGone={onGone}>
      <NoticeIcon name={notificationGlyph(note.type)} />
      <View style={styles.lines}>
        {size
          ? lines.map(({ title, text }) => (
              <NoticeText key={text} size={size}>
                {title !== null && <NoticeText strong size={size}>{text ? title + AFTER_TITLE : title}</NoticeText>}
                {text}
              </NoticeText>
            ))
          : lines.map(({ title, text }) => (
              <Fragment key={text}>
                {title !== null && <NoticeText strong>{title}</NoticeText>}
                <NoticeText>{text}</NoticeText>
              </Fragment>
            ))}
      </View>
    </TableNotice>
  );
}

function Note({ float, rooms, scale, onGone }: { float: Float & { note: FloatNote }; rooms: NoteRooms; scale: number; onGone?: () => void }) {
  const { locale } = useTranslation();
  const { text, note } = float;
  const set = setNote({ title: note.title, text }, rooms, scale, locale, PixelRatio.getFontScale());
  const { x, y, w, h } = set.room;
  return (
    <View pointerEvents="none" {...a11yHidden()} style={[styles.between, { left: x, width: w, top: y, height: h }]}>
      <TableNoteFloat note={note} set={set} scale={scale} onGone={onGone} />
    </View>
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
  hushed = false,
  onNoteGone,
  onSaid,
  scale,
  veiled,
}: {
  float: Float | null;
  at: { x: number; y: number };
  /** Where a refusal's words stand on a bare cloth; null where the key says what is needed. */
  refusal: Rect | null;
  /** The viewer's chosen cards. */
  choice: Choice;
  /** The rooms a note may centre in, the first that holds it before the next: `TableLayout.noteRoom`, or the podium's. */
  between: NoteRooms;
  /** The standings are open over a note's rooms: it goes, and is read from its start once they close. */
  hushed?: boolean;
  /** The note has faded out, so the notification it says is done with. */
  onNoteGone?: () => void;
  /** The refusal has gone. */
  onSaid?: () => void;
  scale: number;
  veiled: boolean;
}) {
  const slot = mockupPx(FLOAT_SLOT, scale);
  const { note } = float ?? {};
  const spoken = float?.note?.title ? `${float.note.title}. ${float.text}` : (float?.text ?? "");
  return (
    <>
      <A11yStatus testID="float-status" label={float?.live ? spoken : ""} veiled={veiled} nonce={float?.id} />
      {float && refuses(float) && <WhileChosen key={`chosen-${float.id}`} choice={choice} onChanged={onSaid} />}
      {float && refusal && refuses(float) && <Refusal key={float.id} text={float.text} scale={scale} place={refusal} onGone={onSaid} />}
      {float && note && !float.over && !hushed && <Note key={float.id} float={{ ...float, note }} rooms={between} scale={scale} onGone={onNoteGone} />}
      {float && float.kind !== "reject" && !note && !float.over && (
        <View pointerEvents="none" {...a11yHidden()} style={[styles.slot, float.kind === "toast" && styles.overBoard, { width: slot, left: at.x - slot / 2, top: at.y }]}>
          {float.kind === "toast" ? <ErrorToast key={float.id} text={float.text} scale={scale} /> : <PassFloat key={float.id} text={float.text} scale={scale} />}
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
