import React, { useEffect, useRef, useState } from "react";
import { Platform, View, Text, StyleSheet, type ScrollViewInstance } from "react-native";
import { router } from "expo-router";
import Animated, { FadeIn } from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import { uiFeedback } from "@/lib/device/feedback";
import { leaveScreen, ScreenHeader } from "@/components/ScreenHeader";
import { Colors, IconSize, Spacing, Radius, FontSize, Surface, Type, Motion } from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useIsLandscape } from "@/lib/device/orientation";
import { markTutorialSeen } from "@/lib/tutorialSeen";
import { useAuth } from "@/context/AuthContext";
import { MenuLayout } from "@/components/MenuLayout";
import { MENU_MAX_W } from "@/components/pageFrame";
import { MenuCard } from "@/components/MenuCard";
import { MenuButton } from "@/components/MenuButton";
import { CardView } from "@/components/CardView";
import { TutorialCard } from "@/components/TutorialCard";
import type { Card } from "@/lib/game/gameEngine";
import {
  buildBeats,
  evaluateExchange,
  evaluatePlay,
  exchangeHand,
  playEnabled,
  stagedLine,
  type ExchangeBeat,
  type PlayBeat,
} from "@/lib/tutorial/beats";
import { clearProgress, loadResumeIndex, saveProgress } from "@/lib/tutorial/progress";
import { useTranslation } from "@/lib/i18n";
import { A11yStatus, a11yHidden } from "@/lib/a11y";
import { WindowTurnChip } from "@/components/table/notices/hud";
import { useCountdown } from "@/components/table/countdown";
import { KeyClock } from "@/components/table/keyClock";
import { GoldText, KEY_CORNER, KeyFace } from "@/components/parts/GoldButton";

/** Lying down, a hand this size stands whole over its buttons on the shortest phone. */
const HAND_SCALE_LANDSCAPE = 0.8;
const PILE_SCALE = 0.625;
const CLOCK_KEY = { w: 118, h: 65, font: 19 };

function BeatTitle({ title }: { title: string }) {
  return (
    <Text style={styles.beatTitle} accessibilityRole="header">
      {title}
    </Text>
  );
}

function Tip({ text, apart = false }: { text: string; apart?: boolean }) {
  return (
    <View style={[styles.tipBox, apart && styles.tipApart]}>
      <Ionicons name="information-circle-outline" size={IconSize.m} color={Colors.accentText} {...a11yHidden()} />
      <Text style={styles.tipText}>{text}</Text>
    </View>
  );
}

function FeedbackBox({ feedback, tight }: { feedback: { ok: boolean; text: string } | null; tight: boolean }) {
  return (
    <>
      <A11yStatus label={feedback?.text ?? ""} role={feedback && !feedback.ok ? "alert" : "text"} />
      {feedback && (
        <View
          testID="tutorial-answer"
          style={[styles.feedbackBox, tight && styles.feedbackTight, feedback.ok ? styles.feedbackOk : styles.feedbackError]}
          {...a11yHidden()}
        >
          <Ionicons
            name={feedback.ok ? "checkmark-circle-outline" : "close-circle-outline"}
            size={IconSize.m}
            color={feedback.ok ? Colors.success : Colors.dangerDim}
            {...a11yHidden()}
          />
          <Text style={[styles.feedbackText, { color: feedback.ok ? Colors.text : Colors.dangerDim }]}>
            {feedback.text}
          </Text>
        </View>
      )}
    </>
  );
}

/** The viewer's own clock as the table runs it, round and round. */
function ClockBeat({ seconds }: { seconds: number }) {
  const { t } = useTranslation();
  const [run, setRun] = useState(0);
  const countdown = useCountdown({ seconds, resetKey: String(run), running: true, onExpire: () => setRun((n) => n + 1) });
  return (
    <View style={styles.clockKey}>
      <KeyClock clock={countdown} timed width={CLOCK_KEY.w} height={CLOCK_KEY.h} corner={KEY_CORNER} scale={1} />
      <KeyFace tone="gold" style={styles.clockKey}>
        <View {...a11yHidden()}>
          <GoldText text={t("gameTable.playLabelGioca")} size={CLOCK_KEY.font} />
        </View>
      </KeyFace>
      <WindowTurnChip countdown={countdown} active scale={1} room={CLOCK_KEY.w} chipText={null} spokenSeat={t("gameTable.a11yYourTurn")} />
    </View>
  );
}

export function TutorialScreen() {
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const reduceMotion = usePrefersReducedMotion();
  const isLandscape = useIsLandscape();
  const BEATS = React.useMemo(() => buildBeats(t), [t]);
  const [stepIndex, setStepIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [beatDone, setBeatDone] = useState(false);

  // Not until the session has been asked: a player who opens this screen and
  // leaves again before AuthProvider answers would otherwise be recorded on
  // the device only, which is the whole defect on the next phone.
  useEffect(() => {
    if (authLoading) return;
    void markTutorialSeen(userId);
  }, [authLoading, userId]);

  useEffect(() => {
    loadResumeIndex(BEATS.map((b) => b.id))
      .then(setStepIndex)
      .finally(() => setLoaded(true))
      .catch(() => {});
  }, [BEATS]);

  const stepId = BEATS[stepIndex]?.id;
  useEffect(() => {
    if (!loaded || !stepId) return;
    void saveProgress(stepId);
  }, [stepId, loaded]);

  // The button that moved on goes with its step, and a browser then drops the keyboard's place to the
  // top of the page. The step's box takes it, not the new title: the entrance starts hidden, and
  // nothing hidden takes focus.
  const stepBox = useRef<React.ComponentRef<typeof View>>(null);
  const scroller = useRef<ScrollViewInstance>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    if (Platform.OS === "web" && document.activeElement === document.body) (stepBox.current as HTMLElement | null)?.focus({ preventScroll: true });
    scroller.current?.scrollTo({ y: 0, animated: false });
  }, [stepIndex]);

  const [shownStep, setShownStep] = useState(stepIndex);
  if (stepIndex !== shownStep) {
    setShownStep(stepIndex);
    setSelectedIds(new Set());
    setFeedback(null);
    setBeatDone(false);
  }

  if (!loaded) return null;

  const beat = BEATS[stepIndex];
  const isLast = stepIndex === BEATS.length - 1;

  async function handleSkip() {
    // Nothing between the press and the navigation may be able to outlive it.
    // The resume marker is not read again until this screen is next opened, so
    // clearing it is started rather than waited on; the seen flag is awaited
    // because the home screen reads it on the very next mount, and the mount
    // effect above has not written it yet if the session is still being asked.
    void clearProgress();
    await markTutorialSeen(userId);
    router.replace("/");
  }

  function goBack() {
    if (stepIndex > 0) {
      moved.current = true;
      setStepIndex((i) => i - 1);
    } else {
      leaveScreen();
    }
  }

  async function goNext() {
    if (isLast) {
      await clearProgress();
      router.replace({ pathname: "/lobby", params: { mode: "bot" } });
      return;
    }
    moved.current = true;
    setStepIndex((i) => i + 1);
  }

  function toggleCard(card: Card, singleSelect: boolean) {
    if (beatDone) return;
    setFeedback(null);
    setSelectedIds((prev) => {
      if (singleSelect) return new Set([card.id]);
      const next = new Set(prev);
      if (next.has(card.id)) next.delete(card.id);
      else next.add(card.id);
      return next;
    });
  }

  function settle(result: { ok: boolean; message: string }) {
    setFeedback({ ok: result.ok, text: result.message });
    uiFeedback(result.ok ? "success" : "error");
    if (result.ok) setBeatDone(true);
  }

  const submitPlay = (b: PlayBeat) => settle(evaluatePlay(selectedIds, b, t));
  const submitPass = (b: PlayBeat) => settle({ ok: true, message: b.successNarrative });

  const submitExchange = (b: ExchangeBeat) => settle(evaluateExchange(selectedIds, b, t));

  const header = (
    <ScreenHeader
      onBack={goBack}
      backLabel={t("tutorial.backA11yLabel")}
      subtitle={
        <View style={styles.progressWrap}>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${((stepIndex + 1) / BEATS.length) * 100}%` }]} />
          </View>
          <Text style={styles.progressText}>
            {t("tutorial.progressText", { current: stepIndex + 1, total: BEATS.length })}
          </Text>
        </View>
      }
      right={
        <MenuButton
          label={t("tutorial.skip")}
          onPress={handleSkip}
          accessibilityLabel={t("tutorial.skipA11yLabel")}
          variant="ghost"
          fullWidth={false}
        />
      }
    />
  );

  function renderBody() {
    if (beat.kind === "info" || beat.kind === "complete") {
      return (
        <MenuCard padding="lg">
          <BeatTitle title={beat.title} />
          {beat.body.map((p, i) => (
            <Text key={i} style={styles.paragraph}>
              {p}
            </Text>
          ))}
          {beat.kind === "info" && beat.cards && (
            <View style={styles.cardRow} {...a11yHidden()}>
              {beat.cards.map((c) => (
                <CardView key={c.id} card={c} scale={PILE_SCALE} compact decorative />
              ))}
            </View>
          )}
          {beat.kind === "info" && beat.clockSeconds !== undefined && (
            <View style={styles.clockRow}>
              <ClockBeat key={beat.id} seconds={beat.clockSeconds} />
            </View>
          )}
        </MenuCard>
      );
    }

    const cardScale = isLandscape ? HAND_SCALE_LANDSCAPE : undefined;
    const cardPadding = isLandscape ? "sm" : "md";
    const told = (
      <MenuCard padding={isLandscape ? "sm" : "lg"} contentStyle={isLandscape ? styles.told : undefined}>
        <BeatTitle title={beat.title} />
        <Text style={styles.instruction}>{beat.instruction}</Text>
        {beat.tip && !isLandscape && <Tip text={beat.tip} />}
      </MenuCard>
    );
    const tipApart = beat.tip && isLandscape ? <Tip text={beat.tip} apart /> : null;
    const goOn = (
      <MenuButton
        label={t("tutorial.continue")}
        onPress={goNext}
        icon={<Ionicons name="arrow-forward" size={IconSize.m} color={Colors.actionInk} />}
      />
    );

    if (beat.kind === "play") {
      const stagedText = stagedLine(beat, selectedIds, beatDone, t);
      const canPlay = playEnabled(beat, selectedIds);
      const pile = beat.demand.toBeat && (
        <MenuCard title={beat.opponentLabel ?? t("tutorial.onTable")} padding={cardPadding}>
          <View style={[styles.cardRow, isLandscape && styles.pileTight]}>
            {beat.demand.toBeat.cards.map((c) => (
              <CardView key={c.id} card={c} scale={PILE_SCALE} compact />
            ))}
          </View>
        </MenuCard>
      );
      const hand = (
        <MenuCard title={t("tutorial.yourHand")} padding={cardPadding} contentStyle={isLandscape ? styles.liftRoom : undefined}>
          <View style={styles.cardRow}>
            {beat.handCards.map((c) => (
              <TutorialCard
                key={c.id}
                testID={`tutorial-card-${c.id}`}
                card={c}
                scale={cardScale}
                selected={selectedIds.has(c.id)}
                disabled={beatDone}
                onPress={() => toggleCard(c, false)}
                style={beat.highlightIds.includes(c.id) ? styles.highlightRing : undefined}
              />
            ))}
          </View>
          <A11yStatus label={stagedText ?? ""} />
          {stagedText !== null && (
            <Text
              testID="tutorial-staged"
              style={[styles.stagedText, canPlay && styles.stagedReady]}
              {...a11yHidden()}
            >
              {stagedText}
            </Text>
          )}
        </MenuCard>
      );
      const actions = beatDone ? goOn : (
        <View style={isLandscape && styles.actionRow}>
          {beat.passes && (
            <View style={isLandscape && styles.passAction}>
              <MenuButton
                label={t("tutorial.pass")}
                variant="secondary"
                onPress={() => submitPass(beat)}
                haptic={null}
                icon={<Ionicons name="hand-left-outline" size={IconSize.m} color={Colors.controlInk} />}
              />
            </View>
          )}
          <View style={isLandscape && styles.action}>
            <MenuButton
              label={t("tutorial.playCombination")}
              onPress={() => submitPlay(beat)}
              haptic={null}
              disabled={!canPlay}
              icon={<Ionicons name="play" size={IconSize.m} color={canPlay ? Colors.actionInk : Colors.textMuted} />}
            />
          </View>
        </View>
      );
      return sideBySide(
        <>{told}{pile}{tipApart}</>,
        hand,
        actions
      );
    }

    // exchange
    const { hand: winnerHand, receivedId } = exchangeHand(beat);
    return sideBySide(
      <>{told}{tipApart}</>,
      (
        <MenuCard title={t("tutorial.yourHandAfterReceiving")} padding={cardPadding} contentStyle={isLandscape ? styles.liftRoom : undefined}>
          <View style={styles.cardRow}>
            {winnerHand.map((c) => {
              const isReceived = c.id === receivedId;
              return (
                <View key={c.id} style={styles.exchangeCardWrap}>
                  <TutorialCard
                    testID={`tutorial-card-${c.id}`}
                    card={c}
                    scale={cardScale}
                    selected={selectedIds.has(c.id)}
                    disabled={beatDone || isReceived}
                    onPress={isReceived ? undefined : () => toggleCard(c, true)}
                  />
                  {isReceived && <Text style={styles.receivedLabel}>{t("tutorial.justReceived")}</Text>}
                </View>
              );
            })}
          </View>
        </MenuCard>
      ),
      beatDone ? goOn : (
        <MenuButton
          label={t("tutorial.giveback")}
          onPress={() => submitExchange(beat)}
          haptic={null}
          disabled={selectedIds.size === 0}
          icon={<Ionicons name="swap-horizontal" size={IconSize.m} color={selectedIds.size > 0 ? Colors.actionInk : Colors.textMuted} />}
        />
      )
    );
  }

  /**
   * What the step says and what it asks for: one column standing up, two lying down. There the answer to a play
   * heads the left one, the only place on the shortest screens that is in view and moves no button.
   */
  function sideBySide(says: React.ReactNode, asks: React.ReactNode, actions: React.ReactNode) {
    const answer = <FeedbackBox feedback={feedback} tight={isLandscape} />;
    if (!isLandscape) return <>{says}{asks}{answer}{actions}</>;
    return (
      <View style={styles.columns}>
        <View style={styles.saysColumn}>{answer}{says}</View>
        <View style={styles.asksColumn}>{asks}{actions}</View>
      </View>
    );
  }

  const informs = beat.kind === "info" || beat.kind === "complete";

  return (
    <MenuLayout scrollable centered={false} scrollRef={scroller}>
      {header}
      <View ref={stepBox} tabIndex={-1} style={isLandscape && styles.midway}>
        <Animated.View
          key={stepIndex}
          entering={reduceMotion ? undefined : FadeIn.duration(Motion.duration.travel)}
          style={[styles.body, isLandscape && !informs && styles.bodyWide]}
        >
          {renderBody()}

          {informs && (
            <MenuButton
              label={beat.cta}
              onPress={goNext}
              haptic={isLast ? "success" : "light"}
              icon={<Ionicons name={beat.kind === "complete" ? "game-controller" : "arrow-forward"} size={IconSize.m} color={Colors.actionInk} />}
            />
          )}

          {beat.kind === "complete" && (
            <View style={styles.postCompleteRow}>
              <MenuButton label={t("tutorial.rereadRules")} variant="secondary" onPress={() => router.push("/rules")} />
              <MenuButton label={t("tutorial.backToHome")} variant="ghost" onPress={() => router.replace("/")} />
            </View>
          )}
        </Animated.View>
      </View>
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  told: { paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs },
  progressWrap: { alignSelf: "stretch", alignItems: "center", gap: Spacing.xxs, paddingHorizontal: Spacing.sm },
  progressTrack: {
    width: "100%",
    height: 8,
    borderRadius: Radius.full,
    ...Surface.sunk,
  },
  progressFill: {
    height: "100%",
    borderRadius: Radius.full,
    backgroundColor: Colors.mark,
  },
  progressText: Type.caption,
  body: { width: "100%", maxWidth: 560, alignSelf: "center", gap: 0 },
  bodyWide: { maxWidth: MENU_MAX_W },
  midway: { marginVertical: "auto" },
  columns: { flexDirection: "row", gap: Spacing.cosy },
  saysColumn: { flex: 2 },
  asksColumn: { flex: 3 },
  actionRow: { flexDirection: "row", gap: Spacing.sm },
  passAction: { flex: 2 },
  action: { flex: 3 },
  liftRoom: { paddingTop: Spacing.md },

  beatTitle: { ...Type.heading, marginBottom: Spacing.cosy },
  paragraph: { ...Type.body, marginBottom: Spacing.sm, lineHeight: 20 },
  instruction: { ...Type.body, color: Colors.text, lineHeight: 20 },

  tipBox: {
    flexDirection: "row",
    gap: Spacing.sm,
    backgroundColor: Colors.fillStrong,
    borderRadius: Radius.md,
    padding: Spacing.sm,
    marginTop: Spacing.sm,
    alignItems: "flex-start",
  },
  tipApart: { marginTop: 0, marginBottom: Spacing.md },
  tipText: { ...Type.caption, color: Colors.text, flex: 1, lineHeight: 16 },

  cardRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
  },
  pileTight: { gap: Spacing.xs },
  clockRow: { alignItems: "flex-start", marginTop: Spacing.md, marginLeft: Spacing.sm, marginBottom: Spacing.sm },
  clockKey: { width: CLOCK_KEY.w, height: CLOCK_KEY.h },
  stagedText: { ...Type.caption, color: Colors.dangerDim, marginTop: Spacing.sm },
  stagedReady: { color: Colors.success },

  highlightRing: {
    borderWidth: 2,
    borderColor: Colors.mark,
    borderRadius: Radius.md,
    padding: Spacing.xxs,
  },

  exchangeCardWrap: { alignItems: "center", gap: Spacing.xs },
  receivedLabel: { ...Type.caption, fontSize: FontSize.xs, textAlign: "center", maxWidth: 60 },

  feedbackBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.sm,
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  feedbackTight: { padding: Spacing.sm },
  feedbackOk: { backgroundColor: Colors.successMuted },
  feedbackError: { backgroundColor: Colors.dangerFill },
  feedbackText: { ...Type.body, flex: 1, lineHeight: 18 },

  postCompleteRow: { gap: Spacing.xs, marginTop: Spacing.sm },
});
