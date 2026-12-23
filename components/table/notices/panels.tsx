import { Fragment, useEffect, useRef, useState, type ComponentProps, type RefObject } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { useAnimatedReaction, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Layer, pressDim, TOUCH_TARGET_MIN } from "@/lib/theme";
import { OPENING_NOTICE_MS } from "@/lib/timeline/turnGates";
import { useTranslation } from "@/lib/i18n";
import { byTestId, restoreFocus } from "@/lib/focus";
import { a11yHidden, a11yState, A11yStatus, a11yTabStop } from "@/lib/a11y";
import { placementMetal, positionLabel } from "@/lib/placement";
import type { PillRow } from "@/lib/game/scorePill";
import { ROUND_STEPS, roundNoteShown, roundRowPop, roundRowTotal } from "@/lib/timeline/roundEnding";
import { getCardDisplayRank, getSuitSymbol, type StartReason } from "@/lib/game/gameEngine";
import { NoticeDim, NoticeDisc, NoticeLine, NoticeMedal, NoticeName, NoticeRule, NoticeText, NoticeTile, TableNotice } from "../TableNotice";
import { noticeBox, panelParts } from "../noticeModel";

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
          {...a11yTabStop(false)}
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

type ResultRow = Pick<PillRow, "before" | "total" | "gain" | "order" | "mine">;

function ResultCell({ caption, testID, pop, children }: { caption: string; testID: string; pop?: ComponentProps<typeof Animated.View>["style"]; children: string }) {
  return (
    <View style={styles.cell}>
      <Animated.View style={pop}>
        <NoticeText strong runtime testID={testID}>
          {children}
        </NoticeText>
      </Animated.View>
      <NoticeLine line="hint">{caption}</NoticeLine>
    </View>
  );
}

/** What the round gave and what it makes, counting with the viewer's own row of the standings. */
function ResultPoints({ row, ending }: { row: ResultRow; ending: SharedValue<number> }) {
  const { t } = useTranslation();
  const [total, setTotal] = useState(row.total);
  useAnimatedReaction(
    () => roundRowTotal(ending.value, row, ROUND_STEPS),
    (now, prev) => {
      if (now !== prev) scheduleOnRN(setTotal, now);
    }
  );
  const pop = useAnimatedStyle(() => {
    const k = roundRowPop(ending.value, row.order, ROUND_STEPS);
    return { opacity: Math.min(1, k), transform: [{ scale: k }] };
  });
  return (
    <>
      <NoticeRule />
      <ResultCell testID="round-result-gain" pop={pop} caption={t("gameTable.roundPoints")}>{`+${total - row.before}`}</ResultCell>
      <NoticeRule />
      <ResultCell testID="round-result-total" caption={t("gameTable.roundTotal")}>{`${total}`}</ResultCell>
    </>
  );
}

const CONTINUE = "round-result-continue";
const FOCUS_SHOWN = [byTestId(CONTINUE)];

/** Where the viewer finished the round and what it paid, between the pile and the hand; where the viewer moves the table on, a press continues. */
export function RoundResultNote({
  place,
  seats,
  scale,
  room,
  onContinue,
  touchSpent,
  rows,
  ending,
}: {
  place: number;
  /** How many sit at the table: its last place wins no medal. */
  seats: number;
  scale: number;
  room?: number;
  onContinue?: () => void;
  /** The touch under way already did something else: it settled the count or closed the panel. */
  touchSpent?: RefObject<boolean>;
  /** The standings, whose own row of the viewer's, a team's in teams mode, is what the round paid; absent in a round with none. */
  rows?: readonly ResultRow[];
  ending: SharedValue<number>;
}) {
  const { t, tn } = useTranslation();
  const metal = placementMetal(place, seats);
  const spent = useRef(false);
  useAnimatedReaction(
    () => roundNoteShown(ending.value) >= 1,
    (shown, was) => {
      if (shown && !was) scheduleOnRN(restoreFocus, FOCUS_SHOWN);
    }
  );
  const row = rows?.find((r) => r.mine);
  const headline = t("gameTable.roundFinished", { position: positionLabel(place, t) });
  const spoken = row ? `${headline}. ${tn("gameTable.roundPointsA11yLabel", row.gain, { total: row.total })}` : headline;
  const hint = t("gameShared.startReasonDismiss");
  const { gap } = noticeBox("roundResult", scale);
  const card = (
    <View {...a11yHidden()}>
      <TableNotice kind="roundResult" tone="neutral" scale={scale} room={room} still>
        <View style={[styles.row, { gap }]}>
          {metal && <NoticeMedal metal={metal} order={row?.order ?? place - 1} ending={ending} />}
          <View>
            <NoticeLine line="main">{headline}</NoticeLine>
            {onContinue && (
              <View style={styles.row}>
                <NoticeLine line="hint">{hint}</NoticeLine>
              </View>
            )}
          </View>
          {row && <ResultPoints row={row} ending={ending} />}
        </View>
      </TableNotice>
    </View>
  );
  return (
    <>
      <A11yStatus label={spoken} />
      {onContinue ? (
        <Pressable
          testID={CONTINUE}
          style={pressDim(styles.reach)}
          // Only a touch passes here, after the table's own capture: a key or a screen reader presses without one.
          onStartShouldSetResponderCapture={() => {
            spent.current = touchSpent?.current ?? false;
            return false;
          }}
          onPress={() => {
            if (!spent.current) onContinue();
            spent.current = false;
          }}
          accessibilityLabel={`${spoken}. ${hint}`}
          {...a11yState({ role: "button" })}
        >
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
  cell: { alignItems: "center" },
  reach: { minHeight: TOUCH_TARGET_MIN, minWidth: TOUCH_TARGET_MIN, justifyContent: "center" },
});
