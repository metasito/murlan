import React, { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { router } from "expo-router";
import { MenuButton } from "@/components/MenuButton";
import { usePage } from "@/components/pageFrame";
import { PAGE_MS } from "@/components/parts/camera";
import { PageShell } from "@/components/PageShell";
import { LoadingBlock } from "@/components/PageState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { LessonMarks } from "@/components/tutorial/LessonMarks";
import type { Felt } from "@/components/tutorial/LessonPile";
import { TutorialStage, type Said } from "@/components/tutorial/TutorialStage";
import { useAuth } from "@/context/AuthContext";
import { a11yVeiled } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { uiFeedback } from "@/lib/device/feedback";
import { leaveScreen } from "@/lib/goHome";
import { buildCombination, TURN_TIMEOUT_MS, type Card } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { Spacing } from "@/lib/theme";
import { markTutorialSeen } from "@/lib/tutorialSeen";
import { buildBeats, evaluateExchange, evaluatePlay, exchangeHand, type Beat, type PlayBeat } from "@/lib/tutorial/beats";
import { clearProgress, loadResumeIndex, saveProgress } from "@/lib/tutorial/progress";
import { evenly } from "@/lib/evenly";

const DEALT = 18;
/** How long a right move is looked at before the lesson goes on, and what a letter of what is said of it needs. */
const LOOKED_AT = { least: 900, letter: 55 };
/** How much larger the table stands as the lesson is left for a match. */
const NEARER = 0.16;
const NONE: readonly Card[] = [];

/** What the opponent still holds at a step: every play of theirs up to it is gone, and an exchange opens a new round. */
function heldThrough(beats: readonly Beat[], step: number): number {
  return beats.slice(0, step + 1).reduce((held, beat) => (beat.kind === "exchange" ? DEALT : held - (beat.demand.toBeat?.cards.length ?? 0)), DEALT);
}

/** What lies on the cloth at a step, before its answer and after it. */
function feltAt(beat: Beat, step: number, done: boolean, played: readonly Card[]): Felt {
  const seq = 2 * step + (done ? 1 : 0);
  if (beat.kind === "exchange") return { combo: null, by: "player", seq };
  if (played.length > 0) return { combo: buildCombination([...played]), by: "player", seq };
  if (done) return { combo: null, by: "dea", seq };
  const { toBeat } = beat.demand;
  return toBeat ? { combo: toBeat, by: "dea", seq, label: beat.opponentLabel } : { combo: null, by: "player", seq };
}

export function TutorialScreen() {
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const { lying } = usePage();
  const BEATS = React.useMemo(() => buildBeats(t), [t]);
  const [stepIndex, setStepIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [feedback, setFeedback] = useState<{ ok: boolean; allowed?: true; text: string } | null>(null);
  /** A wrong move has been made at this step: the cards it asks for are marked from then on. */
  const [helped, setHelped] = useState(false);
  /** Grows with every step back, which lays the table anew. */
  const [table, setTable] = useState(0);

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

  // The key that was pressed can go with its step, and a browser then drops the keyboard's place to
  // the top of the page. The lesson's box takes it: what is new in it starts hidden, and nothing
  // hidden takes focus.
  const lessonBox = useRef<React.ComponentRef<typeof View>>(null);
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    if (!moved) return;
    if (Platform.OS === "web" && document.activeElement === document.body) (lessonBox.current as HTMLElement | null)?.focus({ preventScroll: true });
  }, [stepIndex, moved]);

  const [shownStep, setShownStep] = useState(stepIndex);
  if (stepIndex !== shownStep) {
    setShownStep(stepIndex);
    setSelectedIds(new Set());
    setFeedback(null);
    setHelped(false);
  }

  const done = feedback?.ok === true;
  const isLast = stepIndex === BEATS.length - 1;
  const goesOn = done && !isLast;
  const over = done && isLast;
  const said = feedback?.text ?? "";
  useEffect(() => {
    if (!goesOn) return;
    const on = setTimeout(() => {
      setMoved(true);
      setStepIndex(stepIndex + 1);
    }, Math.max(LOOKED_AT.least, said.length * LOOKED_AT.letter));
    return () => clearTimeout(on);
  }, [goesOn, stepIndex, said]);

  const reduceMotion = usePrefersReducedMotion();
  const [leaving, setLeaving] = useState(false);
  const gone = useOwnedValue(0);
  const left = useAnimatedStyle(() => ({ opacity: 1 - gone.get(), transform: [...evenly(1 + NEARER * gone.get())] }));

  // The first lesson takes several frames to lay out, and its waiting is seen for as long.
  if (!loaded) return <PageShell title={t("tutorial.headerTitle")}><LoadingBlock label={t("common.loading")} /></PageShell>;

  const beat = BEATS[stepIndex];

  async function handleSkip() {
    // Nothing between the press and the navigation may be able to outlive it.
    // The resume marker is not read again until this screen is next opened, so
    // clearing it is started rather than waited on; the seen flag is awaited
    // because the home screen reads it on the very next mount, and the mount
    // effect above has not written it yet if the session is still being asked.
    void clearProgress();
    await markTutorialSeen(userId);
    leaveScreen();
  }

  function goBack() {
    if (stepIndex > 0) {
      setMoved(true);
      setTable((n) => n + 1);
      setStepIndex((i) => i - 1);
    } else {
      leaveScreen();
    }
  }

  function goOn() {
    setMoved(true);
    setStepIndex(stepIndex + 1);
  }

  async function goToMatch() {
    setLeaving(true);
    await clearProgress();
    const open = () => router.replace({ pathname: "/lobby", params: { mode: "bot", after: "lesson" } });
    if (reduceMotion) open();
    else
      gone.set(
        withTiming(1, { duration: PAGE_MS.out, easing: Easing.in(Easing.quad) }, (finished) => {
          "worklet";
          if (finished) scheduleOnRN(open);
        })
      );
  }

  function toggleCard(card: Card, singleSelect: boolean) {
    if (done) return;
    setFeedback(null);
    setSelectedIds((prev) => {
      if (singleSelect) return new Set([card.id]);
      const next = new Set(prev);
      if (next.has(card.id)) next.delete(card.id);
      else next.add(card.id);
      return next;
    });
  }

  function settle(result: { ok: boolean; allowed?: true; message: string }) {
    setFeedback({ ok: result.ok, allowed: result.allowed, text: result.message });
    uiFeedback(result.ok ? "success" : "error");
    if (!result.ok) setHelped(true);
  }

  function submitPass(b: PlayBeat) {
    setSelectedIds(new Set());
    settle({ ok: true, message: b.success ?? t("tutorial.right") });
  }

  const marks = <LessonMarks step={stepIndex} of={BEATS.length} label={t("tutorial.progressText", { current: stepIndex + 1, total: BEATS.length })} />;
  const header = (
    <ScreenHeader
      title={beat.title}
      onBack={goBack}
      backLabel={t("tutorial.backA11yLabel")}
      // Upright the title needs the row.
      subtitle={lying ? undefined : <View style={styles.under}>{marks}</View>}
      right={
        <View style={styles.right}>
          {lying && marks}
          {/* Nothing is left to skip once the last step is done; its room stays, so the header does not move. */}
          <View pointerEvents={over ? "none" : "auto"} style={over && styles.unseen} {...a11yVeiled(over)}>
            <MenuButton label={t("tutorial.skip")} onPress={handleSkip} accessibilityLabel={t("tutorial.skipA11yLabel")} variant="ghost" size="sm" fullWidth={false} />
          </View>
        </View>
      }
    />
  );

  const says: Said = feedback ? { text: feedback.text, tone: feedback.ok ? "right" : feedback.allowed ? "other" : "wrong", waits: feedback.ok && beat.kind === "play" && selectedIds.size > 0 && !reduceMotion } : { text: beat.instruction, tone: "asks" };
  const held = heldThrough(BEATS, stepIndex);
  const picked = (cards: readonly Card[]) => (done ? cards.filter(({ id }) => selectedIds.has(id)) : NONE);

  function lesson() {
    if (beat.kind === "play") {
      const next = BEATS[stepIndex + 1];
      const played = picked(beat.handCards);
      const opens = stepIndex === 0 || !beat.demand.toBeat;
      return (
        <TutorialStage
          key={table}
          header={header}
          said={says}
          held={held}
          passed={done && !beat.passes && next.kind === "play" && next.demand.toBeat === null}
          won={done && beat.passes ? stepIndex : 0}
          felt={feltAt(beat, stepIndex, done, played)}
          played={played}
          hand={{
            cards: beat.handCards,
            selected: selectedIds,
            label: t("tutorial.yourHand"),
            marked: !done && (helped || beat.demand.mustInclude !== null) ? beat.spends : undefined,
            locked: done,
            onPress: (card) => toggleCard(card, false),
          }}
          clockSeconds={beat.timed && !done ? TURN_TIMEOUT_MS / 1000 : undefined}
          play={{ text: t("gameTable.playLabel"), label: t("tutorial.playCombination"), onPress: () => settle(evaluatePlay(selectedIds, beat, t)), disabled: done || selectedIds.size === 0, silent: true }}
          pass={{ text: t("tutorial.pass"), label: beat.passes ? t("tutorial.pass") : t("gameTable.passA11yLabel"), onPress: () => submitPass(beat), disabled: done || opens || !beat.passes }}
          onGoOn={done ? goOn : undefined}
        />
      );
    }

    const { hand, receivedId } = exchangeHand(beat);
    const given = picked(hand)[0];
    return (
      <TutorialStage
        key={table}
        header={header}
        said={says}
        held={done ? held : held - 1}
        passed={false}
        won={0}
        felt={feltAt(beat, stepIndex, done, NONE)}
        played={NONE}
        given={given}
        hand={{ cards: hand, selected: selectedIds, label: t("tutorial.yourHandAfterReceiving"), receivedId, locked: done, onPress: (card) => toggleCard(card, true) }}
        play={
          done
            ? { text: t("gameTable.playLabel"), label: t("tutorial.beat.exchange.cta"), onPress: () => void goToMatch(), disabled: leaving }
            : { text: t("exchange.confirm"), label: t("tutorial.giveback"), onPress: () => settle(evaluateExchange(selectedIds, beat, t)), disabled: selectedIds.size === 0, silent: true }
        }
      />
    );
  }

  return (
    <View ref={lessonBox} tabIndex={-1} style={styles.lesson}>
      <Animated.View style={[styles.lesson, left]}>{lesson()}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  lesson: { flex: 1 },
  unseen: { opacity: 0 },
  under: { flexDirection: "row" },
  right: { flexDirection: "row", alignItems: "center", gap: Spacing.cosy, paddingLeft: Spacing.xs },
});
