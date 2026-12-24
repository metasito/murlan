// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { TFn } from "@/lib/i18n";
import type { NotificationType } from "@/context/NotificationContext";
import { Reading } from "../../lib/tokens.ts";

/** A notification the table says itself: its type's glyph and tone, its title before its words, and how long it is read. */
export type FloatNote = { type: NotificationType; title: string; hold: number };

/**
 * `live` while the state that raised it stands: the region's text goes with it, so the next float is a change.
 * A pass that `closes` the trick is said briefly, and the trick's winner is named once it is `over`; so is the sentence, or
 * the turn, that a refusal stands in the place of.
 */
export type Float = { id: number; kind: "pass" | "autoPass" | "reject" | "toast" | "note"; text: string; live: boolean; note?: FloatNote; closes?: boolean; over?: boolean };

/** What changed under the float in one commit; a field is absent when its input did not change. */
export type FloatInput = {
  /** The game state moved: whether that move was the viewer's own pass. */
  viewerPassed?: boolean;
  /** That pass closed the trick. */
  closedTrick?: boolean;
  /** The error changed, to this; `null` when it cleared. */
  error?: { text: string } | null;
  /** A notification came for the table. */
  note?: FloatNote & { text: string };
  autoPassed?: boolean;
  withdrawn: boolean;
  /** `withdrawn` just turned on. */
  withdrew?: boolean;
};

/**
 * A refusal's words are written lowercase to sit inside a longer label; alone in the float they open a
 * sentence. A note is a sentence already, and may open with a player's name as they spell it.
 */
export const raised = (standing: Float | null, kind: Float["kind"], text: string, live = true): Float => ({
  id: (standing?.id ?? 0) + 1,
  kind,
  text: kind === "note" ? text : text.charAt(0).toLocaleUpperCase() + text.slice(1),
  live,
});

/** Whether a pass still stands where the trick's winner is named. */
export const saysPass = (float: Float | null) => (float?.kind === "pass" || float?.kind === "autoPass") && float.closes === true && !float.over;

const REFUSAL_MS = { least: 1200, letter: 60, most: Reading.notice };
/** How long a refusal is read: longer for longer words. */
export const refusalMs = (text: string) => Math.min(REFUSAL_MS.most, REFUSAL_MS.least + REFUSAL_MS.letter * text.length);

/** Whether a refusal still stands where the table's own words do. */
export const refuses = (float: Float | null) => float?.kind === "reject" && !float.over;

export const floatLabels = (t: TFn) => ({ passed: t("gameShared.passedLabel"), autoPass: t("game.autoPassTitle") });

export function nextFloat(
  prev: Float | null,
  input: FloatInput,
  labels: ReturnType<typeof floatLabels>,
): Float | null {
  let float = prev;
  if (input.viewerPassed) float = { ...raised(float, "pass", labels.passed, !input.withdrawn), ...(input.closedTrick && { closes: true }) };
  else if (input.viewerPassed === false && float?.live) float = { ...float, live: false, ...(float.kind === "reject" && { over: true }) };
  if (input.error) float = raised(float, "toast", input.error.text, !input.withdrawn);
  else if (input.error === null && float?.kind === "toast" && float.live) float = { ...float, live: false };
  if (input.note) {
    const { text, ...note } = input.note;
    float = { ...raised(float, "note", text, !input.withdrawn), note };
  }
  // The state lands no later than the notice (offline one batch, online the server's order). Only a pass is
  // re-titled, in its own life: a timed-out lead is a card the server played, and raises nothing.
  if (input.autoPassed && float?.kind === "pass" && float.live) float = { ...float, kind: "autoPass", text: labels.autoPass };
  if (input.withdrew && float?.live) float = { ...float, live: false };
  return float;
}
