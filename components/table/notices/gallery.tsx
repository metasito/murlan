import type { ReactElement } from "react";
import type { Rect } from "@/components/tableLayout";
import type { KindTone, NoticeKind } from "../noticeModel";
import type { FloatNote } from "../floatModel";
import { setNote } from "../noteSet";
import { ErrorToast, PassFloat, RejectFloat, TableNoteFloat } from "./floats";
import { EmptyHandLine } from "./tableLines";
import { TurnChip } from "./hud";
import { AwayMark, PassedMark } from "./seatMarks";

/** Room enough for a table note's title over its words. */
const ROOMY = { x: 0, y: 0, w: 2000, h: 400 };
/** A strip too short for that, as wide as any plate. */
const SHORT = { x: 0, y: 0, w: 2000, h: 0 };

const noted = (strip: Rect, note: FloatNote, text: string, scale: number) => <TableNoteFloat note={note} set={setNote({ title: note.title, text }, [strip], scale, "it")} scale={scale} />;

const turn = (scale: number) => ({
  scale,
  seconds: 30,
  active: true,
  frozen: true,
  resetKey: "gallery",
  spokenSeat: "",
});

export type NoticeFixture<K extends NoticeKind = NoticeKind> = {
  name: string;
  tone: KindTone<K>;
  render: (scale: number) => ReactElement;
};

export const NOTICE_GALLERY = {
  turn: [
    {
      name: "back online",
      tone: "ok",
      render: (scale) => <TurnChip {...turn(scale)} active={false} connection={{ state: "reconnected", text: "Besnik is back" }} />,
    },
  ],
  passed: [{ name: "a seat passed", tone: "quiet", render: (scale) => <PassedMark scale={scale} /> }],
  away: [{ name: "a seat's line has dropped", tone: "quiet", render: (scale) => <AwayMark scale={scale} /> }],
  passFloat: [{ name: "your own pass", tone: "neutral", render: (scale) => <PassFloat text="Passo" scale={scale} /> }],
  rejectFloat: [
    { name: "a play too low", tone: "bad", render: (scale) => <RejectFloat text="carta troppo bassa" scale={scale} room={ROOMY.w} /> },
    {
      name: "the longest reason",
      tone: "bad",
      render: (scale) => <RejectFloat text="Serve lo stesso tipo di combinazione, o passa" scale={scale} room={ROOMY.w} />,
    },
  ],
  errorToast: [{ name: "the server refuses a pass", tone: "bad", render: (scale) => <ErrorToast text="Non puoi passare" scale={scale} /> }],
  tableNote: [
    {
      name: "back from away",
      tone: "neutral",
      render: (scale) => noted(ROOMY, { type: "game_info", title: "Ndërsa ishe larg", hold: 4000 }, "Pikë +3 · Boti luajti 4 letra · 2 raunde të luajtura", scale),
    },
    {
      name: "a move that never arrived",
      tone: "bad",
      render: (scale) => noted(ROOMY, { type: "game_error", title: "Errore", hold: 4000 }, "La mossa non è arrivata", scale),
    },
  ],
  tableNoteRow: [
    {
      name: "back from away, on a short strip",
      tone: "neutral",
      render: (scale) => noted(SHORT, { type: "game_info", title: "Mentre eri via", hold: 4000 }, "Punti +12 · Il bot ha giocato 13 carte · 3 smazzate giocate", scale),
    },
    {
      name: "a move that never arrived, on a short strip",
      tone: "bad",
      render: (scale) => noted(SHORT, { type: "game_error", title: "Errore", hold: 4000 }, "La mossa non è arrivata", scale),
    },
  ],
  emptyHand: [{ name: "your hand played out", tone: "gold", render: (scale) => <EmptyHandLine scale={scale} /> }],
} satisfies { [K in NoticeKind]: NoticeFixture<K>[] };
