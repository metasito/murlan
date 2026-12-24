import React, { useMemo, useSyncExternalStore, type ComponentProps } from "react";
import { View } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import { useTranslation } from "@/lib/i18n";
import { A11yStatus } from "@/lib/a11y";
import { event } from "@/lib/device/feedback";
import { useGiocaCues } from "@/components/useTableFeedback";
import { GiocaButton } from "./actions";
import { harnessState } from "./chrome";
import { handLabel } from "./spokenLabels";
import { giocaFace, type TableFacts } from "@/lib/table/stagedPlay";
import { cardSpokenName, cardText } from "@/lib/cardNames";
import { keySub } from "./noticeWidth";
import { comboName } from "@/lib/comboName";
import { usePlaySubmit } from "./usePlaySubmit";
import { NO_SELECTION, settle, type Selection, type SelectionMode, type SelectionStore } from "./selection";

/** The selection as it applies to one hand and mode, which is what every leaf subscribes to. */
export type SettledSelection = Pick<SelectionStore, "get" | "subscribe">;

/** Settles once per store value, so a leaf's pick of `ids` is the same array until the store moves. */
export function settledSelection(store: SelectionStore, hand: readonly string[], mode: SelectionMode): SettledSelection {
  let raw: Selection | null = null;
  let shown = NO_SELECTION;
  return {
    subscribe: store.subscribe,
    get: () => {
      const now = store.get();
      if (now !== raw) {
        raw = now;
        shown = settle(now, hand, mode);
      }
      return shown;
    },
  };
}

const NO_IDS: string[] = [];
const stagedCount = (s: Selection) => (s.mode === "exchange" ? 0 : s.ids.length);

/** The hand's spoken status, and the harness's copy of it, around the hand it describes. */
export function HandStatus({
  store,
  cardCount,
  children,
}: {
  store: SettledSelection;
  cardCount: number;
  children: React.ReactNode;
}) {
  const { tn } = useTranslation();
  const count = useSyncExternalStore(store.subscribe, () => stagedCount(store.get()));
  const label = handLabel(cardCount, count, tn);
  return (
    // No `accessible` here: it would hide every card's own label behind one leaf.
    <View {...harnessState({ handState: label })}>
      <A11yStatus label={label} />
      {children}
    </View>
  );
}

/** GIOCA with what it stages: the play and why it is refused, or the exchange's pick. */
export function GiocaControl({
  store,
  facts,
  giveTo,
  lit,
  rejectX,
  rejectPlay,
  onRefuse,
  onPlay,
  onGive,
  clock,
  size,
  width,
  scale,
}: {
  store: SettledSelection;
  facts: TableFacts;
  /** Who the exchange's card goes to, while the exchange has borrowed the key; null for a play. */
  giveTo: string | null;
  lit: boolean;
  rejectX: SharedValue<number>;
  rejectPlay: () => void;
  onRefuse: (reason: string) => void;
  onPlay: (cardIds: string[]) => void;
  onGive: (cardId: string) => void;
  clock: ComponentProps<typeof GiocaButton>["clock"];
  size: number;
  width: number;
  scale: number;
}) {
  const { t, locale } = useTranslation();
  const ids = useSyncExternalStore(store.subscribe, () => store.get().ids);
  const giving = giveTo !== null;
  const selectedIds = giving ? NO_IDS : ids;
  const { hand, isMyTurn, isFinished } = facts;
  const { read, reasonOf, refuse, submit } = usePlaySubmit({ facts, onPlay, onRefuse, rejectPlay });
  const staged = useMemo(() => read(selectedIds), [read, selectedIds]);
  const reason = reasonOf(staged);
  const pick = giving ? (ids[0] ?? null) : null;
  const picked = pick === null ? null : (hand.find((c) => c.id === pick) ?? null);
  const face = giocaFace({ lit, staged, giving: giving ? { picked: picked !== null } : null });
  const { flashStyle, swell } = useGiocaCues(selectedIds.length, isMyTurn && !isFinished, face === "ready");

  // GIOCA is the exchange's confirm: a second button would be the dialog this replaced (#532).
  const give = () => {
    if (pick === null) return refuse(t("exchange.confirmA11yWaiting", { name: giveTo ?? "" }));
    event([{ kind: "give" }]);
    onGive(pick);
  };

  const giveName = giving
    ? picked
      ? t("exchange.confirmA11yReady", { card: cardSpokenName(picked, t), name: giveTo ?? "" })
      : t("exchange.confirmA11yWaiting", { name: giveTo ?? "" })
    : null;

  return (
    <GiocaButton
      face={face}
      label={giving ? t("exchange.confirm") : t("gameTable.playLabelGioca")}
      sub={giving ? (picked && cardText(picked, t)) : staged.combo && keySub(comboName(staged.combo.type, t), scale, locale, width)}
      rejectX={rejectX}
      flashStyle={flashStyle}
      swell={swell}
      onPress={giving ? give : () => submit(selectedIds)}
      // The combination is left out of the name: a button renamed on every tap is
      // re-announced on every tap. `tests/e2e/helpers/bot.ts` reads this exact
      // sentence as the signal that the play is legal.
      a11yLabel={giveName ?? (staged.playable ? t("gameTable.playA11yValid") : t("gameTable.playA11yUnavailable", { reason }))}
      clock={clock}
      size={size}
      width={width}
      scale={scale}
    />
  );
}
