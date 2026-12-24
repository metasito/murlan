import React, { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { CardView } from "@/components/CardView";
import { CARD_TALL } from "@/components/homeCardField";
import { MenuButton } from "@/components/MenuButton";
import { MenuLayout } from "@/components/MenuLayout";
import { NARROW_FROM, useAside } from "@/components/pageFrame";
import { figureOf, JESTER } from "@/components/parts/figureModel";
import { Portrait } from "@/components/parts/Portrait";
import { ScreenHeader } from "@/components/ScreenHeader";
import { TutorialStage, type Said } from "@/components/tutorial/TutorialStage";
import { useAuth } from "@/context/AuthContext";
import { a11yHidden } from "@/lib/a11y";
import { uiFeedback } from "@/lib/device/feedback";
import { useOrientedWindow } from "@/lib/device/orientation";
import { leaveScreen } from "@/lib/goHome";
import type { Card } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { Colors, Font, FontSize, Menu, Spacing, Type } from "@/lib/theme";
import { markTutorialSeen } from "@/lib/tutorialSeen";
import {
  buildBeats,
  evaluateExchange,
  evaluatePlay,
  exchangeHand,
  playEnabled,
  stagedLine,
  type Beat,
  type CompleteBeat,
  type ExchangeBeat,
  type InfoBeat,
  type PlayBeat,
} from "@/lib/tutorial/beats";
import { clearProgress, loadResumeIndex, saveProgress } from "@/lib/tutorial/progress";

/** Of the column beside the slab. */
const JESTER_W = 0.72;
/** The five cards of the first step, in one row of the slab. */
const RANKED = 0.86;
/** Lower than this, what stands beside the thing is set closer. */
const LOW = 300;
const RANKED_NARROW = 0.66;

const DEALT = 18;
/** What the opponent still holds at a step: every play of theirs up to it is gone, and an exchange opens a new round. */
function heldThrough(beats: readonly Beat[], step: number): number {
  return beats.slice(0, step + 1).reduce((held, beat) => (beat.kind === "exchange" ? DEALT : beat.kind === "play" ? held - (beat.demand.toBeat?.cards.length ?? 0) : held), DEALT);
}

export function TutorialScreen() {
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const { lying, w: asideW, h: asideH } = useAside();
  const { width: windowW } = useOrientedWindow();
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
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    if (!moved) return;
    if (Platform.OS === "web" && document.activeElement === document.body) (stepBox.current as HTMLElement | null)?.focus({ preventScroll: true });
  }, [stepIndex, moved]);

  const [shownStep, setShownStep] = useState(stepIndex);
  if (stepIndex !== shownStep) {
    setShownStep(stepIndex);
    setSelectedIds(new Set());
    setFeedback(null);
    setBeatDone(false);
  }

  if (!loaded) return null;

  const beat = BEATS[stepIndex];
  const held = heldThrough(BEATS, stepIndex);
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
      setMoved(true);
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
    setMoved(true);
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

  const progress = t("tutorial.progressText", { current: stepIndex + 1, total: BEATS.length });
  const header = (
    <ScreenHeader
      title={beat.title}
      onBack={goBack}
      backLabel={t("tutorial.backA11yLabel")}
      // Upright the title needs the row.
      subtitle={lying ? undefined : progress}
      right={
        <View style={styles.right}>
          {lying && <Text style={styles.progress}>{progress}</Text>}
          <MenuButton label={t("tutorial.skip")} onPress={handleSkip} accessibilityLabel={t("tutorial.skipA11yLabel")} variant="ghost" size="sm" fullWidth={false} />
        </View>
      }
    />
  );

  function lesson() {
    if (beat.kind === "info" && beat.clockSeconds !== undefined) {
      return (
        <TutorialStage
          step={beat.id}
          header={header}
          said={{ text: beat.body.join(" "), tone: "asks" }}
          spoken={{ text: "", alert: false }}
          held={held}
          passed={false}
          clockSeconds={beat.clockSeconds}
          play={{ text: beat.cta, label: beat.cta, onPress: goNext }}
        />
      );
    }
    if (beat.kind === "info" || beat.kind === "complete") return null;

    const refused = feedback !== null && !feedback.ok;
    const goOn = { text: t("tutorial.continue"), label: t("tutorial.continue"), onPress: goNext };
    const answered: Said | null = feedback && { text: feedback.text, note: feedback.ok ? beat.tip : undefined, tone: feedback.ok ? "right" : "wrong" };
    const asks: Said = { text: beat.instruction, tone: "asks" };
    const picked = (cards: readonly Card[]) => cards.filter(({ id }) => selectedIds.has(id));

    if (beat.kind === "play") {
      const staged = stagedLine(beat, selectedIds, beatDone, t);
      const canPlay = playEnabled(beat, selectedIds);
      const chosen = picked(beat.handCards);
      return (
        <TutorialStage
          step={beat.id}
          header={header}
          said={answered ?? (staged === null ? asks : { text: staged, tone: canPlay ? "staged" : "blocked" })}
          spoken={{ text: feedback?.text ?? staged ?? "", alert: refused }}
          held={held}
          passed={beatDone && !beat.passes}
          pile={beat.demand.toBeat ? { cards: beat.demand.toBeat.cards, label: beat.opponentLabel ?? t("tutorial.onTable") } : undefined}
          played={beatDone && chosen.length > 0 ? chosen : undefined}
          hand={{ cards: beat.handCards, selected: selectedIds, label: t("tutorial.yourHand"), marked: beat.highlightIds, locked: beatDone, onPress: (card) => toggleCard(card, false) }}
          play={beatDone ? goOn : { text: t("gameTable.playLabelGioca"), label: t("tutorial.playCombination"), onPress: () => submitPlay(beat), disabled: !canPlay, silent: true }}
          pass={beat.passes && !beatDone ? { text: t("tutorial.pass"), label: t("tutorial.pass"), onPress: () => submitPass(beat) } : { text: t("tutorial.pass"), label: t("gameTable.passA11yLabel"), onPress: () => {}, disabled: true }}
        />
      );
    }

    const { hand, receivedId } = exchangeHand(beat);
    return (
      <TutorialStage
        step={beat.id}
        header={header}
        said={answered ?? asks}
        spoken={{ text: feedback?.text ?? "", alert: refused }}
        held={beatDone ? held : held - 1}
        passed={false}
        given={beatDone ? picked(hand)[0] : undefined}
        hand={{ cards: hand, selected: selectedIds, label: t("tutorial.yourHandAfterReceiving"), receivedId, locked: beatDone, onPress: (card) => toggleCard(card, true) }}
        play={beatDone ? goOn : { text: t("exchange.confirm"), label: t("tutorial.giveback"), onPress: () => submitExchange(beat), disabled: selectedIds.size === 0, silent: true }}
      />
    );
  }

  const stage = lesson();
  if (stage) {
    return (
      <View ref={stepBox} tabIndex={-1} style={styles.step}>
        {stage}
      </View>
    );
  }

  // The first step and the last stand in the room with the jester; every one between is at the table.
  const { body, cta } = beat as InfoBeat | CompleteBeat;
  const cards = beat.kind === "info" ? beat.cards : undefined;
  return (
    <MenuLayout header={header} aside={lying && <View style={styles.jester}><Portrait name={JESTER} look={figureOf(JESTER)} w={Math.min(asideW * JESTER_W, asideH / CARD_TALL)} /></View>}>
      <View ref={stepBox} tabIndex={-1} style={[styles.body, lying && asideH < LOW && styles.close]}>
        {body.map((p) => (
          <Text key={p} style={styles.paragraph}>{p}</Text>
        ))}
        {cards && (
          <View style={styles.ranked} {...a11yHidden()}>
            {cards.map((c, i) => (
              <React.Fragment key={c.id}>
                {i > 0 && <Text style={styles.beats}>{">"}</Text>}
                <CardView card={c} scale={windowW < NARROW_FROM ? RANKED_NARROW : RANKED} decorative />
              </React.Fragment>
            ))}
          </View>
        )}
        <MenuButton label={cta} onPress={goNext} haptic={isLast ? "success" : "light"} />
        {beat.kind === "complete" && (
          <View style={styles.after}>
            <View style={styles.half}><MenuButton label={t("tutorial.rereadRules")} variant="secondary" size="sm" onPress={() => router.push("/rules")} /></View>
            <View style={styles.half}><MenuButton label={t("tutorial.backToHome")} variant="ghost" size="sm" onPress={() => router.replace("/")} /></View>
          </View>
        )}
      </View>
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  step: { flex: 1 },
  right: { flexDirection: "row", alignItems: "center", gap: Spacing.cosy },
  progress: { fontFamily: Font.title, fontSize: FontSize.md, color: Menu.line, fontVariant: ["tabular-nums"] },
  /** All of the last step on a small phone lying down, its keys included. */
  close: { gap: Spacing.sm },
  body: { gap: Spacing.md },
  paragraph: { ...Type.body, fontSize: FontSize.md, color: Colors.text },
  ranked: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: Spacing.xs },
  beats: { fontFamily: Font.title, fontSize: FontSize.lg, color: Colors.textMuted },
  jester: { alignItems: "center" },
  after: { flexDirection: "row", gap: Spacing.sm },
  half: { flex: 1 },
});
