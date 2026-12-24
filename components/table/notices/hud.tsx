import { useEffect, useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { A11yStatus, a11yGroup, a11yHidden } from "@/lib/a11y";
import { pressDim, TOUCH_TARGET_MIN } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n";
import { clockRunningOut, silence } from "@/lib/device/feedback";
import type { PillNote } from "../exchangeModel";
import { chipConnection, type ConnectionNote } from "../connectionNote";
import { urgentThresholdSeconds, CLOCK_RUNNING_OUT_SECONDS } from "@/components/turnTimerUi";
import { NoticeDot, NoticeKey, NoticeText, TableNotice } from "../TableNotice";
import { NoticeIcon } from "../noticeIcon";
import { noticeBox } from "../noticeModel";
import { linkLines } from "../noticeWidth";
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
  /** False keeps an active clock counting toward its deadline without telling of it: the table has not shown the turn yet. */
  revealed?: boolean;
  /** Whether the count stands beside the words, for a deadline no seat or key carries. */
  counted?: boolean;
  /** False lets an active clock run out without the running-out alarm. */
  warns?: boolean;
  scale: number;
  /** The room its words have (`layout.sentence`), against whose right edge the plate stands: they wrap or ellipsize in it, the clock stays. */
  room?: number;
  /** What the plate reads, null while there is nothing to say: then it is not drawn. */
  chipText: string | null;
  /** The turn as a sentence, which is what the group's name opens with. */
  spokenSeat: string;
  /** Outranks the seat state (`chipConnection`). */
  connection?: ConnectionNote | null;
};

/** The table's sentence with a window of its own, for a screen with no seat ring to share it with. */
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

// The table's one place for words, and the voice of every turn. The seconds are read here, off the window the table owns, so the once-a-second
// tick re-renders a single chip and not the whole board — which, with hands of
// up to 18 cards, matters. It is also the only place that holds both halves of
// what a reader has to hear, since the seconds never leave this component's state.
export function WindowTurnChip({
  countdown,
  active,
  scale,
  room,
  chipText,
  spokenSeat,
  connection: carried = null,
  revealed = true,
  counted = false,
  warns = true,
}: TurnChipProps & { countdown: CountdownClock }) {
  const { tn, locale } = useTranslation();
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
  const count = useClockFade(active && counted && (!connection || muted) ? timeLeft : null, String);
  const countFade = useAnimatedStyle(() => ({ opacity: count.opacity.value }));
  const threshold = urgentThresholdSeconds(seconds);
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
  const tone = connection ? CONNECTION_TONE[connection.state] : "neutral";
  const words = connection ? connection.text : chipText;
  const action = connection?.action;
  const box = noticeBox("turn", scale, room);
  const height = box.height ?? 0;
  // The plate draws the words the group's name, or the button's, already says; without one the name keeps its place.
  const plate = words === null ? <View style={{ width: room, height }} /> : (
    <View {...a11yHidden()} style={styles.words}>
      <TableNotice kind="turn" tone={tone} scale={scale} room={room} stacked={action && linkLines(locale, scale, connection.text, room ?? Infinity)}>
        <View style={[styles.line, { gap: box.gap }]}>
          {connection && <NoticeDot testID="turn-chip-dot" blink={connection.state === "reconnecting"} />}
          <NoticeText>{words}</NoticeText>
        </View>
        {action && <NoticeKey testID="turn-chip-retry">{action.label}</NoticeKey>}
        {count.shown !== null && (
          <Animated.View testID="turn-chip-clock" style={countFade}>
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
          style={pressDim(styles.target)}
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
  words: { alignItems: "flex-end" },
  line: { flexDirection: "row", alignItems: "center", flexShrink: 1 },
  target: { minHeight: TOUCH_TARGET_MIN, justifyContent: "center" },
});
