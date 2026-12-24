import type { ReactElement } from "react";
import { useSharedValue } from "react-native-reanimated";
import { roundEndingOnsets } from "@/lib/timeline/roundEnding";
import { START_CARD, type Card } from "@/lib/game/gameEngine";
import type { KindTone, NoticeKind } from "../noticeModel";
import { ErrorToast, PassFloat, RejectFloat, TableNoteFloat } from "./floats";
import { EmptyHandLine, WaitingLine } from "./tableLines";
import { HudComboPill, OfflinePill, PileNote, TurnChip } from "./hud";
import { EndMatchVote, LeftTable, RoundVote } from "./netNotes";
import { RoundResultNote, WhoStartsCard } from "./panels";
import { TrickWinnerMark } from "./pileNotices";
import type { LastPlayFit } from "../noticeWidth";
import { PassedMark, ReconnectingMark, VacatedMark } from "./seatMarks";

/** Room enough for a table note's title over its words. */
const ROOMY = { w: 2000, h: 400 };
/** A strip too short for that, as wide as any plate. */
const SHORT = { w: 2000, h: 0 };

const PODIUM_ROWS = [3, 2, 1, 0].map((gain, order) => ({ before: 8, total: 8 + gain, gain, order, mine: true }));

/** The result as its ending holds it. */
function SettledResult({ place, scale, onContinue }: { place: number; scale: number; onContinue?: () => void }) {
  const ending = useSharedValue(roundEndingOnsets(PODIUM_ROWS.length).close);
  return <RoundResultNote place={place} seats={PODIUM_ROWS.length} scale={scale} onContinue={onContinue} rows={[PODIUM_ROWS[place - 1]]} ending={ending} />;
}

const card = (rank: Card["rank"], suit: Card["suit"]): Card => ({ id: `${rank}_${suit}`, rank, suit, isJoker: false });
const PAIR = [card("9", "hearts"), card("9", "clubs")];
const RUN = [card("5", "hearts"), card("6", "clubs"), card("7", "spades"), card("8", "diamonds"), card("9", "clubs")];
const HALF = 168;
const named = (name: string, cards: LastPlayFit["cards"]): LastPlayFit => ({ cards, lines: [name], size: 15, w: 0 });

const turn = (scale: number, lit: boolean, seconds: number) => ({
  scale,
  lit,
  seconds,
  active: true,
  frozen: true,
  resetKey: "gallery",
  chipText: lit ? "Your turn" : "Turn of Besnik",
  spokenSeat: "",
});

const vote = (voted: boolean, votes: number) => ({ voted, votes, total: 4, onPress: () => {} });

export type NoticeFixture<K extends NoticeKind = NoticeKind> = {
  name: string;
  tone: KindTone<K>;
  render: (scale: number) => ReactElement;
};

export const NOTICE_GALLERY = {
  hudCombo: [
    { name: "a pair", tone: "neutral", render: (scale) => <HudComboPill scale={scale} room={HALF * scale} play={{ cards: PAIR, fit: named("Coppia", "all") }} /> },
    { name: "a run, by its ends", tone: "neutral", render: (scale) => <HudComboPill scale={scale} room={HALF * scale} play={{ cards: RUN, fit: named("Scala ×5", "ends") }} /> },
  ],
  pileNote: [
    { name: "an exchange's card resting on the pile", tone: "lit", render: (scale) => <PileNote scale={scale} note={{ text: "Luan dà 2♥ a Ana", testID: "exchange-pill-note" }} /> },
  ],
  turn: [
    { name: "a bot on move", tone: "neutral", render: (scale) => <TurnChip {...turn(scale, false, 30)} /> },
    { name: "your turn", tone: "lit", render: (scale) => <TurnChip {...turn(scale, true, 30)} /> },
    { name: "your last seconds", tone: "urgent", render: (scale) => <TurnChip {...turn(scale, true, 3)} /> },
    {
      name: "reconnecting",
      tone: "neutral",
      render: (scale) => <TurnChip {...turn(scale, true, 30)} connection={{ state: "reconnecting", text: "Reconnecting…" }} />,
    },
    {
      name: "back online",
      tone: "ok",
      render: (scale) => <TurnChip {...turn(scale, true, 30)} active={false} connection={{ state: "reconnected", text: "Besnik is back" }} />,
    },
    {
      name: "offline",
      tone: "bad",
      render: (scale) => <TurnChip {...turn(scale, true, 30)} connection={{ state: "offline", text: "No internet" }} />,
    },
    {
      name: "given up",
      tone: "bad",
      render: (scale) => (
        <TurnChip {...turn(scale, true, 30)} connection={{ state: "lost", text: "Connection lost", action: { label: "Try again", onPress: () => {} } }} />
      ),
    },
  ],
  offline: [{ name: "off the table", tone: "solid", render: (scale) => <OfflinePill scale={scale} /> }],
  leftTable: [
    {
      name: "the vote deadline gave your seat to a bot",
      tone: "neutral",
      render: (scale) => <LeftTable scale={scale} live reclaiming={false} onReclaim={() => {}} onLeave={() => {}} />,
    },
  ],
  roundResult: [
    { name: "you finished first, offline", tone: "neutral", render: (scale) => <SettledResult place={1} scale={scale} onContinue={() => {}} /> },
    { name: "you finished second, online", tone: "neutral", render: (scale) => <SettledResult place={2} scale={scale} /> },
    { name: "you finished third, online", tone: "neutral", render: (scale) => <SettledResult place={3} scale={scale} /> },
    { name: "you finished last, online", tone: "neutral", render: (scale) => <SettledResult place={4} scale={scale} /> },
  ],
  whoStarts: [
    {
      name: "a seat holds the start card, gated",
      tone: "neutral",
      render: (scale) => (
        <WhoStartsCard
          gated
          scale={scale}
          starterName="Besnik"
          starterIsViewer={false}
          reason={{ type: "start_card", card: { id: "3_clubs", rank: "3", suit: "clubs", isJoker: false }, playerIdx: 1 }}
        />
      ),
    },
    {
      name: "you hold the 3 of spades",
      tone: "neutral",
      render: (scale) => (
        <WhoStartsCard
          gated={false}
          scale={scale}
          starterName="Ana"
          starterIsViewer
          reason={{ type: "start_card", card: START_CARD, playerIdx: 0 }}
        />
      ),
    },
    {
      name: "a seat lost the round",
      tone: "neutral",
      render: (scale) => (
        <WhoStartsCard gated scale={scale} starterName="Gent" starterIsViewer={false} reason={{ type: "lost_round", playerIdx: 3 }} />
      ),
    },
  ],
  trickWinner: [{ name: "a seat took the round", tone: "lit", render: (scale) => <TrickWinnerMark scale={scale} name="Besnik" /> }],
  passed: [{ name: "a seat passed", tone: "quiet", render: (scale) => <PassedMark scale={scale} /> }],
  reconnecting: [
    { name: "a seat reconnecting", tone: "quiet", render: (scale) => <ReconnectingMark seconds={25} resetKey="gallery" scale={scale} /> },
  ],
  vacated: [{ name: "a seat left", tone: "quiet", render: (scale) => <VacatedMark username="Besnik" scale={scale} /> }],
  passFloat: [{ name: "your own pass", tone: "neutral", render: (scale) => <PassFloat text="Passo" scale={scale} /> }],
  rejectFloat: [
    { name: "a play too low", tone: "bad", render: (scale) => <RejectFloat text="carta troppo bassa" scale={scale} /> },
    {
      name: "the longest reason, mirrored",
      tone: "bad",
      render: (scale) => <RejectFloat text="deve avere lo stesso numero di carte di quella sul tavolo" scale={scale} mirrored />,
    },
  ],
  errorToast: [{ name: "the server refuses a pass", tone: "bad", render: (scale) => <ErrorToast text="Non puoi passare" scale={scale} /> }],
  tableNote: [
    {
      name: "back from away",
      tone: "neutral",
      render: (scale) => (
        <TableNoteFloat note={{ type: "game_info", title: "Ndërsa ishe larg", hold: 4000 }} text="Pikë +3 · Boti luajti 4 letra · 2 raunde të luajtura" scale={scale} strip={ROOMY} />
      ),
    },
    {
      name: "a move that never arrived",
      tone: "bad",
      render: (scale) => <TableNoteFloat note={{ type: "game_error", title: "Errore", hold: 4000 }} text="La mossa non è arrivata" scale={scale} strip={ROOMY} />,
    },
  ],
  tableNoteRow: [
    {
      name: "back from away, on a short strip",
      tone: "neutral",
      render: (scale) => (
        <TableNoteFloat note={{ type: "game_info", title: "Mentre eri via", hold: 4000 }} text="Punti +12 · Il bot ha giocato 13 carte · 3 smazzate giocate" scale={scale} strip={SHORT} />
      ),
    },
    {
      name: "a move that never arrived, on a short strip",
      tone: "bad",
      render: (scale) => <TableNoteFloat note={{ type: "game_error", title: "Errore", hold: 4000 }} text="La mossa non è arrivata" scale={scale} strip={SHORT} />,
    },
  ],
  waitingOthers: [{ name: "you went out", tone: "gold", render: (scale) => <WaitingLine scale={scale} /> }],
  emptyHand: [{ name: "your hand played out", tone: "gold", render: (scale) => <EmptyHandLine scale={scale} /> }],
  endMatchVote: [
    { name: "a seat left, no votes", tone: "neutral", render: (scale) => <EndMatchVote {...vote(false, 0)} scale={scale} /> },
    { name: "another seat voted", tone: "neutral", render: (scale) => <EndMatchVote {...vote(false, 1)} scale={scale} /> },
    { name: "you voted", tone: "lit", render: (scale) => <EndMatchVote {...vote(true, 2)} scale={scale} /> },
  ],
  roundVote: [
    { name: "the round is over", tone: "neutral", render: (scale) => <RoundVote {...vote(false, 0)} scale={scale} /> },
    { name: "another seat is ready", tone: "neutral", render: (scale) => <RoundVote {...vote(false, 1)} scale={scale} /> },
    { name: "you are ready", tone: "lit", render: (scale) => <RoundVote {...vote(true, 2)} scale={scale} /> },
  ],
} satisfies { [K in NoticeKind]: NoticeFixture<K>[] };
