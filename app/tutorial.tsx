import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import { router } from "expo-router";
import Animated, { FadeIn } from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import { uiFeedback } from "@/lib/device/feedback";
import { leaveScreen, ScreenHeader } from "@/components/ScreenHeader";
import { Colors, IconSize, Spacing, Radius, FontSize, Type, Motion } from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { markTutorialSeen } from "@/lib/tutorialSeen";
import { useAuth } from "@/context/AuthContext";
import { MenuLayout } from "@/components/MenuLayout";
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
import { TurnChip } from "@/components/table/notices/hud";
import { CHIP_KEYS } from "@/components/turnTimerUi";

function FeedbackBox({ feedback }: { feedback: { ok: boolean; text: string } | null }) {
  return (
    <>
      <A11yStatus label={feedback?.text ?? ""} role={feedback && !feedback.ok ? "alert" : "text"} />
      {feedback && (
        <View
          style={[styles.feedbackBox, feedback.ok ? styles.feedbackOk : styles.feedbackError]}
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

export default function TutorialScreen() {
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const reduceMotion = usePrefersReducedMotion();
  const BEATS = React.useMemo(() => buildBeats(t), [t]);
  const [stepIndex, setStepIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [beatDone, setBeatDone] = useState(false);
  const [clockRun, setClockRun] = useState(0);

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
          <Text style={styles.beatTitle} accessibilityRole="header">
            {beat.title}
          </Text>
          {beat.body.map((p, i) => (
            <Text key={i} style={styles.paragraph}>
              {p}
            </Text>
          ))}
          {beat.kind === "info" && beat.cards && (
            <View style={styles.cardRow} {...a11yHidden()}>
              {beat.cards.map((c) => (
                <CardView key={c.id} card={c} scale={0.625} compact decorative />
              ))}
            </View>
          )}
          {beat.kind === "info" && beat.clockSeconds !== undefined && (
            <View style={styles.clockRow}>
              <TurnChip
                seconds={beat.clockSeconds}
                active
                resetKey={String(clockRun)}
                onExpire={() => setClockRun((n) => n + 1)}
                scale={1}
                lit
                chipText={t(CHIP_KEYS.yourTurn)}
                spokenSeat={t("gameTable.a11yYourTurn")}
              />
            </View>
          )}
        </MenuCard>
      );
    }

    if (beat.kind === "play") {
      const stagedText = stagedLine(beat, selectedIds, beatDone, t);
      const canPlay = playEnabled(beat, selectedIds);
      return (
        <>
          <MenuCard padding="lg">
            <Text style={styles.beatTitle} accessibilityRole="header">{beat.title}</Text>
            <Text style={styles.instruction}>{beat.instruction}</Text>
            {beat.tip && (
              <View style={styles.tipBox}>
                <Ionicons name="information-circle-outline" size={IconSize.m} color={Colors.gold} {...a11yHidden()} />
                <Text style={styles.tipText}>{beat.tip}</Text>
              </View>
            )}
          </MenuCard>

          {beat.demand.toBeat && (
            <MenuCard title={beat.opponentLabel ?? t("tutorial.onTable")}>
              <View style={styles.cardRow}>
                {beat.demand.toBeat.cards.map((c) => (
                  <CardView key={c.id} card={c} scale={0.625} compact />
                ))}
              </View>
            </MenuCard>
          )}

          <MenuCard title={t("tutorial.yourHand")}>
            <View style={styles.cardRow}>
              {beat.handCards.map((c) => (
                <TutorialCard
                  key={c.id}
                  testID={`tutorial-card-${c.id}`}
                  card={c}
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

          <FeedbackBox feedback={feedback} />

          {!beatDone && beat.passes && (
            <MenuButton
              label={t("tutorial.pass")}
              variant="secondary"
              onPress={() => submitPass(beat)}
              haptic={null}
              icon={<Ionicons name="hand-left-outline" size={IconSize.m} color={Colors.gold} />}
            />
          )}
          {!beatDone ? (
            <MenuButton
              label={t("tutorial.playCombination")}
              onPress={() => submitPlay(beat)}
              haptic={null}
              disabled={!canPlay}
              icon={<Ionicons name="play" size={IconSize.m} color={Colors.bg} />}
            />
          ) : (
            <MenuButton
              label={t("tutorial.continue")}
              onPress={goNext}
              icon={<Ionicons name="arrow-forward" size={IconSize.m} color={Colors.bg} />}
            />
          )}
        </>
      );
    }

    // exchange
    const { hand: winnerHand, receivedId } = exchangeHand(beat);
    return (
      <>
        <MenuCard padding="lg">
          <Text style={styles.beatTitle} accessibilityRole="header">{beat.title}</Text>
          <Text style={styles.instruction}>{beat.instruction}</Text>
          <View style={styles.tipBox}>
            <Ionicons name="information-circle-outline" size={IconSize.m} color={Colors.gold} {...a11yHidden()} />
            <Text style={styles.tipText}>{beat.tip}</Text>
          </View>
        </MenuCard>

        <MenuCard title={t("tutorial.yourHandAfterReceiving")}>
          <View style={styles.cardRow}>
            {winnerHand.map((c) => {
              const isReceived = c.id === receivedId;
              return (
                <View key={c.id} style={styles.exchangeCardWrap}>
                  <TutorialCard
                    card={c}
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

        <FeedbackBox feedback={feedback} />

        {!beatDone ? (
          <MenuButton
            label={t("tutorial.giveback")}
            onPress={() => submitExchange(beat)}
            haptic={null}
            disabled={selectedIds.size === 0}
            icon={<Ionicons name="swap-horizontal" size={IconSize.m} color={Colors.bg} />}
          />
        ) : (
          <MenuButton label={t("tutorial.continue")} onPress={goNext} icon={<Ionicons name="arrow-forward" size={IconSize.m} color={Colors.bg} />} />
        )}
      </>
    );
  }

  return (
    <MenuLayout scrollable centered={false}>
      {header}
      <Animated.View
        key={stepIndex}
        entering={reduceMotion ? undefined : FadeIn.duration(Motion.duration.travel)}
        style={styles.body}
      >
        {renderBody()}

        {(beat.kind === "info" || beat.kind === "complete") && (
          <MenuButton
            label={beat.cta}
            onPress={goNext}
            haptic={isLast ? "success" : "light"}
            icon={<Ionicons name={beat.kind === "complete" ? "game-controller" : "arrow-forward"} size={IconSize.m} color={Colors.bg} />}
          />
        )}

        {beat.kind === "complete" && (
          <View style={styles.postCompleteRow}>
            <MenuButton label={t("tutorial.rereadRules")} variant="secondary" onPress={() => router.push("/rules")} />
            <MenuButton label={t("tutorial.backToHome")} variant="ghost" onPress={() => router.replace("/")} />
          </View>
        )}
      </Animated.View>
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  progressWrap: { alignSelf: "stretch", alignItems: "center", gap: Spacing.xxs, paddingHorizontal: Spacing.sm },
  progressTrack: {
    width: "100%",
    height: 4,
    borderRadius: Radius.full,
    backgroundColor: Colors.border,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: Radius.full,
    backgroundColor: Colors.gold,
  },
  progressText: Type.caption,
  body: { width: "100%", maxWidth: 560, alignSelf: "center", gap: 0 },

  beatTitle: { ...Type.heading, marginBottom: Spacing.cosy },
  paragraph: { ...Type.body, marginBottom: Spacing.sm, lineHeight: 20 },
  instruction: { ...Type.body, color: Colors.text, lineHeight: 20 },

  tipBox: {
    flexDirection: "row",
    gap: Spacing.sm,
    backgroundColor: Colors.goldMuted,
    borderRadius: Radius.md,
    padding: Spacing.sm,
    marginTop: Spacing.sm,
    alignItems: "flex-start",
  },
  tipText: { ...Type.caption, color: Colors.text, flex: 1, lineHeight: 16 },

  cardRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
  },
  clockRow: { alignItems: "flex-start", marginTop: Spacing.sm },
  stagedText: { ...Type.caption, color: Colors.dangerDim, marginTop: Spacing.sm },
  stagedReady: { color: Colors.success },

  highlightRing: {
    borderWidth: 2,
    borderColor: Colors.gold,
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
    borderWidth: 1,
  },
  feedbackOk: { backgroundColor: Colors.successMuted, borderColor: Colors.success },
  feedbackError: { backgroundColor: Colors.redMuted, borderColor: Colors.dangerDim },
  feedbackText: { ...Type.body, flex: 1, lineHeight: 18 },

  postCompleteRow: { gap: Spacing.xs, marginTop: Spacing.sm },
});
