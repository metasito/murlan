import React, { memo, useMemo, useState, useSyncExternalStore, type ComponentProps } from "react";
import { propsEqualExcept, shallowEqual } from "@/lib/memo";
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
import { usePlayRead, usePlaySubmit, type PlayActions } from "./usePlaySubmit";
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

/** One refusal: the next is another object, whatever it says. */
export interface Refused { need: string }

/** A press on GIOCA, or on what the exchange has borrowed it for: by the table it is called with, not by the key as last drawn. */
export function useGiocaPress({ store, facts, giveTo, onGive, ...actions }: PlayActions & {
  store: SettledSelection;
  facts: TableFacts;
  giveTo: string | null;
  onGive: (cardId: string) => void;
}): () => void {
  const { t } = useTranslation();
  const { refuse, submit } = usePlaySubmit({ facts, ...actions });
  return () => {
    const { ids } = store.get();
    if (giveTo === null) return void submit(ids);
    // GIOCA is the exchange's confirm: a second button would be the dialog this replaced (#532).
    if (ids.length === 0) return refuse(t("exchange.confirmA11yWaiting", { name: giveTo }), t("exchange.needCard"));
    event([{ kind: "give" }]);
    onGive(ids[0]);
  };
}

/** GIOCA with what it stages: the play and why it is refused, or the exchange's pick. */
export const GiocaControl = memo(function GiocaControl({
  store,
  facts,
  giveTo,
  lit,
  rejectX,
  refused,
  saidOnCloth,
  onPress,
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
  /** What the last refused press asked for, while it stands and the same cards are chosen. */
  refused: Refused | null;
  /** The cloth is saying why a move was refused, so the key does not ask as well. */
  saidOnCloth: boolean;
  /** `useGiocaPress`, by way of the table: this key is drawn a little behind it. */
  onPress: () => void;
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
  const { read, reasonOf, needOf } = usePlayRead(facts);
  const staged = useMemo(() => read(selectedIds), [read, selectedIds]);
  const reason = reasonOf(staged);
  const pick = giving ? (ids[0] ?? null) : null;
  const picked = pick === null ? null : (hand.find((c) => c.id === pick) ?? null);
  const face = giocaFace({ lit, staged, giving: giving ? { picked: picked !== null } : null });
  const { flashStyle, swell } = useGiocaCues(selectedIds.length, isMyTurn && !isFinished, face === "ready");

  const chosen = ids.join();
  const [answered, setAnswered] = useState({ refused, chosen });
  if (answered.refused !== refused) setAnswered({ refused, chosen });
  const asks = refused && answered.chosen === chosen ? refused.need : isMyTurn && !giving && !saidOnCloth ? needOf(staged) : null;
  const plays = giving ? (picked && cardText(picked, t)) : staged.combo && comboName(staged.combo.type, t);
  const words = plays ?? asks;

  const giveName = giving
    ? picked
      ? t("exchange.confirmA11yReady", { card: cardSpokenName(picked, t), name: giveTo ?? "" })
      : t("exchange.confirmA11yWaiting", { name: giveTo ?? "" })
    : null;

  return (
    <GiocaButton
      face={face}
      label={giving ? t("exchange.confirm") : t("gameTable.playLabel")}
      sub={words && keySub(words, scale, locale, width)}
      refused={refused && answered.chosen === chosen ? refused : null}
      rejectX={rejectX}
      flashStyle={flashStyle}
      swell={swell}
      onPress={onPress}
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
}, propsEqualExcept({ clock: shallowEqual }));
