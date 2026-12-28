import React, { memo, useCallback, useLayoutEffect, useMemo, useState } from "react";
import { propsEqualExcept, shallowEqual } from "@/lib/memo";
import { useDerivedValue, useSharedValue, type SharedValue } from "react-native-reanimated";
import { A11yStatus } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import type { ExchangeAnnounceData } from "@/lib/game/sharedGameFlow";
import type { CardFrom } from "@/components/flightPose";
import type { HandOrder } from "@/components/useHandOrder";
import { useHandRise, type ViewersLamp } from "./handLight";
import type { ExchangeStages } from "./exchangeModel";
import { StraightHand, useHandArrival, type HandDeal } from "./hand";
import { useReceivedMark } from "./receivedMark";
import { HandStatus, type SettledSelection } from "./selectionLeaves";
import { arrangedLabel } from "./spokenLabels";
import { usePlaySubmit, type PlayActions } from "./usePlaySubmit";
import type { TableFacts } from "@/lib/table/stagedPlay";
import type { HandSelection } from "./useSelection";

const NO_DROP: PlayActions = { onPlay: () => {}, onRefuse: () => {}, rejectPlay: () => {} };

interface HandRowProps {
  facts: TableFacts;
  /** The turn as the table shows it, which waits out the deal. */
  turnShown: boolean;
  /** The hand is as large as it is on the turn. */
  handOnTurn: boolean;
  /** The viewer has something to do with the hand (`handRaised`). */
  lit: boolean;
  /** Null for a spectator, whose hand is backs and is nobody's to arrange. */
  viewerSeat: number | null;
  arrangement: HandOrder;
  exchange: {
    shown: ExchangeAnnounceData | null;
    stages: ExchangeStages;
    giveableIds: string[] | undefined;
    lifted: SharedValue<string[]>;
  };
  deal: { key: number; hand: HandDeal | undefined };
  geometry: {
    availW: number;
    roomW: number;
    ceiling: number;
    raise: number;
    scale: number;
    onOrigins: (origins: ReadonlyMap<string, CardFrom>) => void;
  };
  /** The round's latest move, for the mark on the received card. */
  moves: { seq: number; ownPlay: boolean };
  selection: { store: SettledSelection; ui: HandSelection; onActivate: (id: string) => void; onClear: () => void; onRefused?: () => void };
  /** Shakes the chosen cards as it shakes the key that refused them. */
  rejectX: SharedValue<number>;
  /** The viewer's own lamp, which the hand comes nearer under. */
  lamp: ViewersLamp;
  /** How a drag onto the table plays, and the light it is told by; absent where GIOCA is not there to be pressed. */
  drop?: PlayActions & { facts: TableFacts; armed: SharedValue<boolean> };
  /** Called while a drag has a card out of the hand, and at once if it is given while one is. */
  onCardHeld?: () => void;
}

/**
 * The viewer's own row: the hand as the exchange leaves it on the table, arranged, and announced.
 * Its own module so a test mocking `StraightHand` off `./hand` still sees every render of it.
 */
export const HandRow = memo(function HandRow({
  facts,
  turnShown,
  handOnTurn,
  lit,
  viewerSeat,
  arrangement,
  exchange,
  deal,
  geometry,
  selection,
  moves,
  rejectX,
  lamp,
  drop,
  onCardHeld,
}: HandRowProps) {
  const { t } = useTranslation();
  const spectating = viewerSeat === null;
  const { arranged: shownHand, moveTo, order } = arrangement;
  const { handOnTable, holding, leavingId, arrivingIndex, descendingId, receivedId } = useHandArrival({
    hand: shownHand,
    sorted: facts.hand,
    order,
    announced: exchange.shown,
    stages: exchange.stages,
    viewerSeat,
  });
  // The choice leaves the store with the card, in this same commit; its lift does not go before the leg has it.
  const leaving = useSharedValue(leavingId);
  useLayoutEffect(() => leaving.set(leavingId), [leaving, leavingId]);
  const { shown: chosen, tap } = selection.ui;
  const shown = useDerivedValue(() => (leaving.value === undefined ? chosen.value : [...chosen.value, leaving.value]));
  const ui = useMemo(() => ({ shown, tap }), [shown, tap]);
  const markedId = useReceivedMark({ receivedId, round: deal.key, moveSeq: moves.seq, ownPlay: moves.ownPlay });
  // Where the last move put a card. A drag shows its own answer; the discrete
  // actions behind it (WCAG 2.5.7) move a card with nothing on screen changing
  // for whoever asked, so the live region below says where it went.
  const [arranged, setArranged] = useState<{ id: string; to: number } | null>(null);
  const arrange = useCallback(
    (moved: string | readonly string[], to: number) => {
      moveTo(moved, to);
      setArranged({ id: typeof moved === "string" ? moved : moved[0], to });
    },
    [moveTo]
  );
  const arrangedA11yLabel = useMemo(
    () =>
      arranged === null
        ? null
        : arrangedLabel(
            shownHand.find((c) => c.id === arranged.id),
            arranged.to,
            handOnTable.length,
            t
          ),
    [arranged, shownHand, handOnTable.length, t]
  );

  const near = handOnTurn && !facts.isFinished;
  const rise = useHandRise(near, lit, lamp);
  const { read, submit } = usePlaySubmit({ facts: drop?.facts ?? facts, ...(drop ?? NO_DROP) });
  const armed = drop?.armed;
  const settled = deal.hand === undefined && !holding && exchange.giveableIds === undefined;
  const play = useMemo(
    () => (settled && armed !== undefined ? { legal: (ids: readonly string[]) => read(ids).playable, submit, armed } : undefined),
    [armed, settled, read, submit]
  );

  return (
    <HandStatus store={selection.store} cardCount={handOnTable.length}>
      {arrangedA11yLabel !== null && <A11yStatus label={arrangedA11yLabel} />}
      <StraightHand
        key={deal.key}
        faceDown={spectating}
        cards={handOnTable}
        store={selection.store}
        selection={ui}
        onActivate={selection.onActivate}
        onClear={selection.onClear}
        disabled={facts.isFinished || spectating}
        giveableIds={exchange.giveableIds}
        giveHint={t("exchange.cardA11yHint")}
        refuseHint={t("exchange.cardA11yNotGiveable")}
        availW={geometry.availW}
        roomW={geometry.roomW}
        isMyTurn={turnShown && !facts.isFinished}
        large={near}
        rise={rise}
        lit={lit}
        scale={geometry.scale}
        // Off whenever a card is held back or lent: the fan is drawn
        // without the state's hand, but `arrange` moves within it, so
        // a drop would land a slot from where the finger let go.
        onReorder={spectating || holding ? undefined : arrange}
        play={spectating ? undefined : play}
        onCardHeld={onCardHeld}
        arrivingIndex={arrivingIndex}
        descendingId={descendingId}
        receivedId={receivedId}
        onRefused={selection.onRefused}
        markedId={markedId}
        lifted={exchange.lifted}
        rejectX={rejectX}
        ceiling={geometry.ceiling}
        raise={geometry.raise}
        onOrigins={geometry.onOrigins}
        // Only while the opening is still owed. Named rather than
        // counted to: Maestro's `index` sorts by position, and the
        // arc puts the outermost card below its neighbours (#757).
        deal={deal.hand}
        startCardId={facts.demand.mustInclude?.id}
      />
    </HandStatus>
  );
}, propsEqualExcept<HandRowProps>({ exchange: shallowEqual, deal: shallowEqual, geometry: shallowEqual, lamp: shallowEqual, moves: shallowEqual, selection: shallowEqual, drop: shallowEqual }));
