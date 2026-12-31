import { useCallback, useEffect, useRef, useState } from "react";
import type { ViewedGameState } from "@/shared/protocol";
import type { ServerError } from "@/context/OnlineGameContext";
import { useTranslation } from "@/lib/i18n";
import { moveSince } from "@/lib/game/moves";
import { viewerOwnsSeat } from "@/components/seatLayout";
import { uiFeedback } from "@/lib/device/feedback";
import { noticeDuration, type NotificationData } from "@/context/NotificationContext";
import { floatLabels, nextFloat, raised, refusalMs, type Float } from "./floatModel";


/**
 * The float over the pile: what each new state, refusal, auto-pass and notification for the table raises, and a
 * refusal raised by hand. Each auto-pass also warns the hand; a notification waits out the opening gate, and
 * stays the queue's until its note has gone, so the next one waits behind it.
 */
export function useTableFloat(i: {
  gameState: ViewedGameState;
  error: ServerError | null;
  autoPassed: number;
  withdrawn: boolean;
  viewerSeat: number;
  spectating: boolean;
  notice: NotificationData | null;
  takeNotice: (n: NotificationData) => void;
}): { float: Float | null; raise: (kind: "reject", text: string) => void; noteGone: () => void; said: () => void } {
  const { gameState, error, autoPassed, withdrawn, viewerSeat, spectating, notice, takeNotice } = i;
  const { t } = useTranslation();
  const shownNotice = withdrawn ? null : notice;
  const inputs = { gameState, error, autoPassed, withdrawn, notice: shownNotice };
  const [seen, setSeen] = useState<typeof inputs>({ ...inputs, error: null, notice: null });
  const [float, setFloat] = useState<Float | null>(null);
  const moved = seen.gameState !== gameState;
  const move = moved ? moveSince(seen.gameState.lastMove, gameState.lastMove) : null;
  const erred = seen.error?.seq !== error?.seq;
  const noticed = seen.notice !== shownNotice;
  if (moved || erred || noticed || seen.autoPassed !== autoPassed || seen.withdrawn !== withdrawn) {
    setSeen(inputs);
    const shown = nextFloat(
      float,
      {
        // A state that only says who is watching now is no news to what is being read.
        viewerPassed: moved && (move || seen.gameState.watchers === gameState.watchers)
          ? move?.kind === "pass" && viewerOwnsSeat(move.seat, viewerSeat, spectating)
          : undefined,
        error: erred ? error : undefined,
        note:
          noticed && shownNotice
            ? { type: shownNotice.type, title: shownNotice.type === "afk" || shownNotice.title === t("common.notice") ? null : shownNotice.title, text: shownNotice.message, hold: noticeDuration(shownNotice) }
            : noticed && !withdrawn
              ? null
              : undefined,
        autoPassed: seen.autoPassed !== autoPassed,
        withdrawn,
        withdrew: withdrawn && !seen.withdrawn,
      },
      floatLabels(t)
    );
    if (shown !== float) setFloat(shown);
  }
  const noteGone = useCallback(() => {
    if (shownNotice) takeNotice(shownNotice);
    // Still drawn, it would play its life again whenever its room asks for another plate.
    setFloat((standing) => (standing?.kind === "note" ? { ...standing, over: true } : standing));
  }, [shownNotice, takeNotice]);
  // A note the player has had time to read is not said again by the banner once something covers the table.
  useEffect(() => {
    if (!shownNotice) return;
    const since = performance.now();
    return () => {
      if (performance.now() - since >= noticeDuration(shownNotice) / 2) takeNotice(shownNotice);
    };
  }, [shownNotice, takeNotice]);
  // A later float that replaces the note ends it as surely as its fade does.
  useEffect(() => {
    if (float?.kind !== "note" && shownNotice) takeNotice(shownNotice);
  }, [float, shownNotice, takeNotice]);
  useEffect(() => {
    if (!float?.live) return;
    const id = setTimeout(() => setFloat((standing) => (standing === float ? { ...float, live: false } : standing)), float.note?.hold ?? refusalMs(float.text));
    return () => clearTimeout(id);
  }, [float]);
  const counted = useRef(autoPassed);
  useEffect(() => {
    if (autoPassed > counted.current) uiFeedback("warn");
    counted.current = autoPassed;
  }, [autoPassed]);
  const raise = useCallback((kind: "reject", text: string) => setFloat((standing) => raised(standing, kind, text)), []);
  const said = useCallback(() => setFloat((standing) => standing && { ...standing, live: false, over: true }), []);
  return { float, raise, noteGone, said };
}
