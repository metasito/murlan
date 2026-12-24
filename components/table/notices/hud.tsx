import { useEffect, useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { A11yStatus, a11yGroup, a11yHidden } from "@/lib/a11y";
import { pressDim, TOUCH_TARGET_MIN } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n";
import { clockRunningOut, silence } from "@/lib/device/feedback";
import type { PillNote } from "../exchangeModel";
import { chipConnection, type ConnectionNote } from "../connectionNote";
import { chipDrawsSeconds, urgentThresholdSeconds, CLOCK_RUNNING_OUT_SECONDS } from "@/components/turnTimerUi";
import { NoticeDot, NoticeKey, NoticeText, TableNotice } from "../TableNotice";
import { NoticeIcon } from "../noticeIcon";
import { noticeBox } from "../noticeModel";
import { useClockFade } from "../useClockFade";
import { useCountdown, useSecondsLeft, wholeSeconds, type CountdownClock } from "../countdown";

const CONNECTION_TONE = { offline: "bad", reconnecting: "neutral", reconnected: "ok", back: "ok", lost: "bad" } as const;

export function OfflinePill({ scale, shown = true }: { scale: number; shown?: boolean }) {
  const { t } = useTranslation();
  return (
    <TableNotice kind="offline" tone="solid" scale={scale} shown={shown}>
      <NoticeIcon name="warning" />
      <NoticeText testID="offline-banner-text">{t("offlineBanner.text")}</NoticeText>
    </TableNotice>
  );
}

/** The last play, or the empty table, in one quiet line under the turn pill. */
export function HudComboPill({
  scale,
  room,
  play,
  shown = true,
}: {
  scale: number;
  room?: number;
  shown?: boolean;
  play: { name: string; combo: string; mark?: "bomb" | "royal" | null } | null;
}) {
  const { t } = useTranslation();
  return (
    <TableNotice kind="hudCombo" tone="neutral" scale={scale} room={room} shown={shown}>
      {play === null ? (
        <NoticeText>{t("gameShared.emptyTable")}</NoticeText>
      ) : (
        <>
          <NoticeText runtime>{play.name}</NoticeText>
          {play.mark && <NoticeIcon name={play.mark === "bomb" ? "flame" : "star"} testID="hud-combo-mark" />}
          <NoticeText strong>{play.combo}</NoticeText>
        </>
      )}
    </TableNotice>
  );
}

/** What an exchange's card did, under the pile it rests on. */
export function PileNote({ scale, room, note }: { scale: number; room?: number; note: PillNote }) {
  return (
    <TableNotice kind="pileNote" tone="lit" scale={scale} room={room} still>
      {note.joker && <NoticeIcon name="star" testID="pile-note-joker" />}
      <NoticeText testID={note.testID}>{note.text}</NoticeText>
    </TableNotice>
  );
}

type TurnChipProps = {
  active: boolean;
  /** False keeps an active clock counting toward its deadline without drawing it: the table has not shown the turn yet. */
  revealed?: boolean;
  /** True while PASSA and GIOCA carry the deadline: the chip leaves them the seconds they draw (`chipDrawsSeconds`). */
  keyClock?: boolean;
  /** False lets an active clock run out without the running-out alarm. */
  warns?: boolean;
  scale: number;
  /** The chip's own box (`layout.turnPill`): its words wrap or ellipsize in it, the clock stays. */
  size?: { w: number; h: number; lines: number };
  lit: boolean;
  /** The seat state as the chip draws it: short, glanceable. */
  chipText: string;
  /** The same state as a sentence, which is what the group's name opens with. */
  spokenSeat: string;
  /** Outranks the seat state (`chipConnection`). */
  connection?: ConnectionNote | null;
};

/** A chip that owns its window, for a screen with no seat ring to share it with. */
export function TurnChip({
  seconds,
  resetKey,
  onExpire,
  frozen = false,
  ...chip
}: TurnChipProps & {
  seconds: number;
  /** Restarts the countdown whenever it changes — one full clock per turn. */
  resetKey: string;
  /** Holds the count without counting down or sounding, and runs on from it once released. */
  frozen?: boolean;
  onExpire?: () => void;
}) {
  const countdown = useCountdown({ seconds, resetKey: `${resetKey}|${chip.active}`, running: chip.active, held: frozen, onExpire });
  return <WindowTurnChip countdown={countdown} {...chip} />;
}

// The seconds are read here, off the window the table owns, so the once-a-second
// tick re-renders a single chip and not the whole board — which, with hands of
// up to 18 cards, matters. It is also the only place that holds both halves of
// what a reader has to hear, since the seconds never leave this component's state.
export function WindowTurnChip({
  countdown,
  active,
  scale,
  size,
  lit,
  chipText,
  spokenSeat,
  connection: carried = null,
  revealed = true,
  keyClock = false,
  warns = true,
}: TurnChipProps & { countdown: CountdownClock }) {
  const { tn } = useTranslation();
  const connection = chipConnection(carried, active);
  const seconds = countdown.seconds;
  const timeLeft = useSecondsLeft(countdown, active);
  const runningOut = active && warns && countdown.counting && timeLeft > 0 && timeLeft <= CLOCK_RUNNING_OUT_SECONDS;
  // The sound answers a tick into the last seconds, never a chip that mounts inside them; a hold before its ticks start puts it off to the resume.
  const voice = useRef({ key: countdown.key, left: timeLeft, sounded: false, sounding: false, putOff: false });
  useEffect(() => {
    const v = voice.current;
    const crossed = v.key === countdown.key && timeLeft < v.left;
    if (v.key !== countdown.key) Object.assign(v, { key: countdown.key, sounded: false, putOff: false });
    v.left = timeLeft;
    if (!runningOut || !(v.putOff || (crossed && !v.sounded))) return;
    Object.assign(v, { sounded: true, sounding: true, putOff: false });
    clockRunningOut(performance.now() + countdown.seconds * 1000 - countdown.elapsedMs());
  }, [countdown, timeLeft, runningOut]);
  useEffect(() => {
    const v = voice.current;
    return () => {
      if (!v.sounding) return;
      v.sounding = false;
      v.putOff = silence("clockRunningOut");
    };
  }, [runningOut, countdown.key]);

  const muted = connection?.state === "reconnecting" || connection?.state === "lost" || connection?.state === "offline";
  const count = useClockFade(active && chipDrawsSeconds({ revealed, keyClock }, timeLeft, seconds) && (!connection || muted) ? timeLeft : null, String);
  const countFade = useAnimatedStyle(() => ({ opacity: count.opacity.value }));
  const threshold = urgentThresholdSeconds(seconds);
  const ember = lit && active && timeLeft > 0 && timeLeft <= CLOCK_RUNNING_OUT_SECONDS;
  // A live region speaks every time its text changes, so seconds in its label
  // are an interruption a second for the length of the round. Two moments in a
  // turn are worth one; between them an empty label and an unchanged one are
  // the same silence. The group's name below is where the seconds stay
  // readable in between, and a name is spoken on landing rather than on change.
  //
  // Empty rather than unmounted or veiled: a region that arrives with its text
  // already in it announces nothing, so the node has to outlive the turn.
  const announce = connection
    ? connection.text
    : active && (timeLeft === wholeSeconds(seconds * 1000) || timeLeft === threshold)
      ? tn("gameTable.a11ySecondsLeft", timeLeft)
      : "";
  const label = connection
    ? connection.text
    : active && revealed
      ? `${spokenSeat} ${tn("gameTable.a11ySecondsLeft", timeLeft)}`
      : spokenSeat;
  const tone = connection ? CONNECTION_TONE[connection.state] : ember ? "urgent" : lit ? "lit" : "neutral";
  const action = connection?.action;
  const slop = Math.max(0, (TOUCH_TARGET_MIN - (size?.h ?? noticeBox("turn", scale).height ?? 0)) / 2);
  // The plate draws the words the group's name, or the button's, already says.
  const plate = (
    <View {...a11yHidden()}>
      <TableNotice kind="turn" tone={tone} scale={scale} size={size}>
        <NoticeDot testID="turn-chip-dot" blink={connection?.state === "reconnecting"} />
        {action ? (
          <View style={styles.overKey}>
            <NoticeText>{connection.text}</NoticeText>
            <NoticeKey testID="turn-chip-retry">{action.label}</NoticeKey>
          </View>
        ) : (
          <NoticeText>{connection ? connection.text : chipText}</NoticeText>
        )}
        {count.shown !== null && (
          <Animated.View testID="turn-chip-clock" style={[styles.clock, countFade]}>
            <NoticeText strong={!muted} warn={!muted && count.shown <= threshold} testID="turn-chip-count">
              {count.shown}
            </NoticeText>
          </Animated.View>
        )}
      </TableNotice>
    </View>
  );
  return (
    <>
      {/* Its own node, and outside the group rather than under it: a live
          region announces rather than being landed on (CLAUDE.md), and
          `accessible` seals every descendant into one leaf on iOS. */}
      <A11yStatus label={announce} live={connection?.state === "offline" ? "assertive" : "polite"} />
      {action ? (
        <Pressable
          testID="turn-chip-action"
          onPress={action.onPress}
          accessibilityRole="button"
          accessibilityLabel={`${connection.text}, ${action.label}`}
          style={pressDim(styles.target, { paddingVertical: slop, marginVertical: -slop })}
        >
          {plate}
        </Pressable>
      ) : (
        <View {...a11yGroup(label)}>{plate}</View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  clock: { marginLeft: "auto" },
  overKey: { flexShrink: 1, alignItems: "flex-start" },
  target: { minHeight: TOUCH_TARGET_MIN, justifyContent: "center" },
});
