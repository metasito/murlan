import { useCallback } from "react";
import { event, uiFeedback } from "@/lib/device/feedback";
import { useTranslation } from "@/lib/i18n";
import { playNeedLabel, playRefusalLabel } from "@/lib/table/playRefusal";
import { readStagedPlay, type StagedPlay, type TableFacts } from "@/lib/table/stagedPlay";

export interface PlayActions {
  /** Only ever called with a selection that is a legal play. */
  onPlay: (cardIds: string[]) => void;
  /** `need` is the reason in a key's few words. */
  onRefuse: (reason: string, need: string) => void;
  rejectPlay: () => void;
}

/** What chosen cards come to on the table as `facts` has it, and why they may not be played. */
export function usePlayRead(facts: TableFacts) {
  const { t } = useTranslation();
  const read = useCallback((cardIds: readonly string[]) => readStagedPlay({ ...facts, selectedIds: [...cardIds] }), [facts]);
  const reasonOf = useCallback(
    ({ refusal }: StagedPlay) =>
      playRefusalLabel({ refusal, isMyTurn: facts.isMyTurn, isFinished: facts.isFinished, openingCard: facts.demand.mustInclude }, t),
    [facts, t]
  );
  const needOf = useCallback(({ refusal }: StagedPlay) => playNeedLabel(refusal, facts.demand, t), [facts, t]);
  return { read, reasonOf, needOf };
}

/** The one way cards are played or refused, by GIOCA and by a drag onto the table. */
export function usePlaySubmit({ facts, onPlay, onRefuse, rejectPlay }: PlayActions & { facts: TableFacts }) {
  const { t } = useTranslation();
  const { read, reasonOf, needOf } = usePlayRead(facts);
  // The button stays pressable while it is unavailable so a refusal has a
  // channel: a rigid haptic, a shake, and the reason in words.
  const refuse = useCallback(
    (reason: string, need: string) => {
      event([{ kind: "reject" }]);
      onRefuse(reason, need);
      rejectPlay();
    },
    [onRefuse, rejectPlay]
  );
  /** Whether the cards were played. */
  const submit = useCallback(
    (cardIds: readonly string[]): boolean => {
      const staged = read(cardIds);
      if (!staged.playable) {
        refuse(reasonOf(staged), needOf(staged) ?? t(staged.cards.length > 0 ? "gameTable.need.other" : "gameTable.need.choose"));
        return false;
      }
      // Haptic only: the landing sounds when the card reaches the pile.
      uiFeedback("selection");
      // The validated set, not the raw selection: the server rejects — silently —
      // any request naming a card the hand does not hold.
      onPlay(staged.cards.map((c) => c.id));
      return true;
    },
    [read, reasonOf, needOf, refuse, onPlay, t]
  );
  return { read, refuse, submit };
}
