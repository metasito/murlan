import { Fragment, useEffect, useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Layer, TOUCH_TARGET_MIN } from "@/lib/theme";
import { OPENING_NOTICE_MS } from "@/lib/timeline/turnGates";
import { useTranslation } from "@/lib/i18n";
import { a11yHidden, a11yState, A11yStatus } from "@/lib/a11y";
import { positionLabel } from "@/lib/placement";
import { getCardDisplayRank, getSuitSymbol, type StartReason } from "@/lib/game/gameEngine";
import { NoticeDim, NoticeDisc, NoticeLine, NoticeName, NoticeTile, TableNotice } from "../TableNotice";
import { panelParts } from "../noticeModel";

const GATE_Z = Layer.hint;
const PANEL_Z = Layer.hint + 1;
const NAME = "\u0000";

type TFunction = ReturnType<typeof useTranslation>["t"];
type WhoStarts = {
  reason: StartReason;
  starterName: string;
  starterIsViewer: boolean;
  /** The exchange was one-way: this seat, the winner, had nothing from 3 to 10 to give back. */
  nothingBack?: { name: string; isViewer: boolean };
};

function whoStartsWords(t: TFunction, { reason, starterName, starterIsViewer, nothingBack }: WhoStarts) {
  const card = reason.type === "start_card" ? reason.card : undefined;
  const rank = card ? getCardDisplayRank(card.rank) : "";
  const suit = card ? getSuitSymbol(card.suit) : "";
  const sub =
    card && !(card.rank === "3" && card.suit === "spades")
      ? t("gameShared.startReasonCardSub")
      : nothingBack
        ? t(nothingBack.isViewer ? "gameShared.startReasonOneWaySubYou" : "gameShared.startReasonOneWaySub", { name: nothingBack.name })
        : "";
  const main =
    card && starterIsViewer
      ? t("gameTable.startCardBannerSelf", { rank, suit })
      : t(
          reason.type === "lost_round"
            ? "gameShared.startReasonLostRound"
            : reason.type === "won_no_exchange"
              ? "gameShared.startReasonWonNoExchange"
              : "gameShared.startReasonCard",
          { name: NAME, rank, suit }
        );
  const runs = main.split(NAME);
  return { card, rank, runs, sub, spoken: [runs.join(starterName), sub].filter(Boolean).join(". ") };
}

export function WhoStartsCard({ gated, scale, ...who }: WhoStarts & { gated: boolean; scale: number }) {
  const { t } = useTranslation();
  const { card, rank, runs, sub } = whoStartsWords(t, who);
  const part = panelParts(scale);
  return (
    <TableNotice kind="whoStarts" tone="neutral" scale={scale}>
      <View style={[styles.row, { gap: part.rowGap }]}>
        {card?.suit ? (
          <NoticeTile rank={rank} suit={card.suit} />
        ) : who.starterIsViewer ? (
          <NoticeDisc>{t("gameShared.you")}</NoticeDisc>
        ) : (
          <NoticeDisc initial={who.starterName} />
        )}
        <View style={[styles.words, { gap: part.subGap }]}>
          <NoticeLine line="main">
            {runs.map((run, i) => (
              <Fragment key={i}>
                {i > 0 && <NoticeName>{who.starterName}</NoticeName>}
                {run}
              </Fragment>
            ))}
          </NoticeLine>
          {sub ? <NoticeLine line="sub">{sub}</NoticeLine> : null}
        </View>
      </View>
      {gated && <NoticeLine line="hint">{t("gameShared.startReasonDismiss")}</NoticeLine>}
    </TableNotice>
  );
}

/**
 * Who opens the round, and why: one panel from the deal until the first play. While `gated` it
 * holds the table over a dimmed felt, releasing on its own reading budget or on one tap anywhere.
 */
export function WhoStartsPanel({
  gated,
  veiled,
  onDone,
  scale,
  tableLeft,
  tableRight,
  ...who
}: WhoStarts & {
  gated: boolean;
  /** Withdraws the sentence once the gate has lifted; the gate itself answers to nothing. */
  veiled: boolean;
  /** Told once, when the gate opens — by the clock or by the player. */
  onDone: () => void;
  scale: number;
  tableLeft: number;
  tableRight: number;
}) {
  const { t } = useTranslation();
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  });
  useEffect(() => {
    if (!gated) return;
    const timer = setTimeout(() => doneRef.current(), OPENING_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [gated]);

  return (
    <>
      <A11yStatus testID="who-starts-status" label={whoStartsWords(t, who).spoken} role="alert" live="assertive" veiled={veiled && !gated} />
      {gated && (
        <Pressable
          testID="start-reason-gate"
          onPress={() => doneRef.current()}
          accessibilityLabel={t("gameShared.startReasonDismiss")}
          style={styles.gate}
          {...a11yHidden()}
        >
          <NoticeDim />
        </Pressable>
      )}
      <View pointerEvents="none" {...a11yHidden()} style={[styles.layer, { left: tableLeft, right: tableRight }]}>
        <WhoStartsCard gated={gated} scale={scale} {...who} />
      </View>
    </>
  );
}

/** Where the viewer finished the round, over its held result; where the viewer moves the table on, a press continues. */
export function RoundResultNote({ place, scale, room, onContinue }: { place: number; scale: number; room?: number; onContinue?: () => void }) {
  const { t } = useTranslation();
  const headline = t("gameTable.roundFinished", { position: positionLabel(place, t) });
  const hint = t("gameShared.startReasonDismiss");
  const card = (
    <View {...a11yHidden()}>
      <TableNotice kind="roundResult" tone="neutral" scale={scale} room={room}>
        <NoticeLine line="main">{headline}</NoticeLine>
        {onContinue && <NoticeLine line="hint">{hint}</NoticeLine>}
      </TableNotice>
    </View>
  );
  return (
    <>
      <A11yStatus label={headline} />
      {onContinue ? (
        <Pressable testID="round-result-continue" style={styles.reach} onPress={onContinue} accessibilityLabel={`${headline}. ${hint}`} {...a11yState({ role: "button" })}>
          {card}
        </Pressable>
      ) : (
        card
      )}
    </>
  );
}

const styles = StyleSheet.create({
  gate: { ...StyleSheet.absoluteFill, zIndex: GATE_Z },
  layer: {
    position: "absolute",
    top: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    zIndex: PANEL_Z,
  },
  row: { flexDirection: "row", alignItems: "center" },
  words: { flex: 1, minWidth: 0 },
  reach: { minHeight: TOUCH_TARGET_MIN, minWidth: TOUCH_TARGET_MIN, justifyContent: "center" },
});
