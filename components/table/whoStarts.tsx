import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import Animated, { ReduceMotion, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { tableFontSize } from "@/components/cardFaceModel";
import type { WordPlace } from "@/components/tableLayout";
import { a11yHidden, A11yStatus, a11yVeiled } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { getCardDisplayRank, getSuitSymbol, START_CARD, type StartReason } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { Font, Layer, motionMs, pressDim, TableLook } from "@/lib/theme";
import { OPENING_NOTICE_MS } from "@/lib/timeline/turnGates";
import { ClothWord } from "./clothWord";
import { TableText } from "./TableText";

type TFunction = ReturnType<typeof useTranslation>["t"];
export type WhoStarts = {
  reason: StartReason;
  starterName: string;
  starterIsViewer: boolean;
  /** The exchange was one-way: this seat, the winner, had nothing from 3 to 10 to give back. */
  nothingBack?: { name: string; isViewer: boolean };
};

/** Marks where the name goes in a sentence, whichever end of it a language puts it at. */
const NAME = "\u0000";
const WHY = { lost_round: "gameShared.opensAfterLoss", won_no_exchange: "gameShared.opensAfterWin", start_card: null } as const;
const SPOKEN = { lost_round: "gameShared.startReasonLostRound", won_no_exchange: "gameShared.startReasonWonNoExchange", start_card: "gameShared.startReasonCard" } as const;

/** Who opens, in a few words for the cloth, the reason under them, and the whole of it for a reader. */
export function whoStartsWords(t: TFunction, { reason, starterName, starterIsViewer, nothingBack }: WhoStarts) {
  const card = reason.type === "start_card" ? reason.card : undefined;
  const rank = card ? getCardDisplayRank(card.rank) : "";
  const suit = card ? getSuitSymbol(card.suit) : "";
  const why = WHY[reason.type];
  const sub =
    card && !(card.rank === START_CARD.rank && card.suit === START_CARD.suit)
      ? t("gameShared.startReasonCardSub")
      : nothingBack
        ? t(nothingBack.isViewer ? "gameShared.startReasonOneWaySubYou" : "gameShared.startReasonOneWaySub", { name: nothingBack.name })
        : "";
  const said = card && starterIsViewer ? t("gameTable.startCardBannerSelf", { rank, suit }) : t(SPOKEN[reason.type], { name: starterName, rank, suit });
  return {
    runs: (starterIsViewer ? t("gameShared.opensYou") : t("gameShared.opens", { name: NAME })).split(NAME),
    card: card ? ` · ${rank}${suit}` : "",
    under: sub || (why ? t(why) : ""),
    spoken: [said, sub].filter(Boolean).join(". "),
  };
}

/**
 * Who opens the round, for a reader, from the deal until the first play. While `gated` it holds the
 * table, releasing on its own reading budget or on one touch anywhere, which the table hears on its way to what is under it
 * (`GameTable`), and at once under a viewer already choosing. A reader, from whom the table is withdrawn meanwhile, has a key for it.
 */
export function WhoStartsGate({ gated, veiled, choosing, onDone, ...who }: WhoStarts & {
  gated: boolean;
  /** Withdraws the sentence once the gate has lifted; the gate itself answers to nothing. */
  veiled: boolean;
  /** Whether the viewer has chosen cards already, as they can while the exchange is still being told. */
  choosing: () => boolean;
  /** Told once, when the gate opens — by the clock or by the player. */
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const doneRef = useRef(onDone);
  const choosingRef = useRef(choosing);
  useLayoutEffect(() => {
    doneRef.current = onDone;
    choosingRef.current = choosing;
  });
  useLayoutEffect(() => {
    if (gated && choosingRef.current()) doneRef.current();
  }, [gated]);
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
          pointerEvents="none"
          onPress={() => doneRef.current()}
          accessibilityRole="button"
          accessibilityLabel={t("gameShared.startReasonDismiss")}
          style={pressDim(styles.gate)}
          {...a11yVeiled(veiled)}
        />
      )}
    </>
  );
}

const UNDER = { text: 14, h: 18 };

interface WordsPlace {
  at: WordPlace;
  /** How wide they may be. */
  room: number;
  scale: number;
  /** While the table comes out of a room. */
  arriving?: object;
}

/** The same words on the cloth where the turn is called, under every card, until `who` is null. */
export function WhoStartsWords({ who, ...place }: WordsPlace & { who: WhoStarts | null }) {
  const [last, setLast] = useState(who);
  if (who !== null && JSON.stringify(who) !== JSON.stringify(last)) setLast(who);
  return last && <Words key={`${last.reason.type}:${last.reason.playerIdx}`} {...place} who={last} shown={who !== null} onGone={() => setLast(null)} />;
}

function Words({ at, room, scale, arriving, who, shown, onGone }: WordsPlace & { who: WhoStarts; shown: boolean; onGone: () => void }) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const seen = useOwnedValue(0);
  const gone = useRef(onGone);
  useEffect(() => {
    gone.current = onGone;
  });
  const fade = motionMs("notice", reduceMotion);
  useEffect(() => {
    const leave = () => gone.current();
    seen.set(
      withTiming(shown ? 1 : 0, { duration: fade, reduceMotion: ReduceMotion.Never }, (finished) => {
        "worklet";
        if (finished && !shown) scheduleOnRN(leave);
      })
    );
  }, [seen, shown, fade]);
  const style = useAnimatedStyle(() => ({ opacity: seen.value }));
  const { runs, card, under } = whoStartsWords(t, who);
  const mine = who.starterIsViewer;
  const underH = under ? UNDER.h * scale : 0;
  const word = { scale, height: at.h, mine };
  return (
    <Animated.View testID="who-starts" pointerEvents="none" {...a11yHidden()} style={[styles.at, { left: at.centreX - room / 2, width: room, top: at.y - underH, height: at.h + underH }, arriving]}>
      <Animated.View style={[styles.words, style]}>
      <View style={styles.row}>
        {runs[0] !== "" && <ClothWord {...word}>{runs[0]}</ClothWord>}
        {runs.length > 1 && (
          <ClothWord {...word} numberOfLines={1}>
            {who.starterName}
          </ClothWord>
        )}
        <View style={styles.rest}>
          <ClothWord {...word}>{`${runs[1] ?? ""}${card}`}</ClothWord>
        </View>
      </View>
      {under !== "" && (
        <TableText numberOfLines={1} style={[styles.under, { fontSize: tableFontSize(UNDER.text, scale), lineHeight: underH }]}>
          {under}
        </TableText>
      )}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  gate: { ...StyleSheet.absoluteFill, zIndex: Layer.hint },
  at: { position: "absolute" },
  words: { alignItems: "center" },
  row: { flexDirection: "row", maxWidth: "100%" },
  rest: { flexShrink: 0 },
  under: { fontFamily: Font.tableBold, color: TableLook.ivory },
});
