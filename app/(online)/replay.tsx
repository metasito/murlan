// Replay screen — a third thin adapter over the shared <GameTable>.
//
// It holds one number, the move index, and derives the whole table from it.
// The table is given `spectating`, which is exactly right: a replay has no
// seat and no hand, so every seat draws face-down and no action button exists.

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { queryKey, useApi } from "@/lib/queries";
import { GameTable } from "@/components/GameTable";
import { MenuLayout } from "@/components/MenuLayout";
import { View, StyleSheet } from "react-native";
import { ScreenHeader, leaveScreen } from "@/components/ScreenHeader";
import { MenuCard } from "@/components/MenuCard";
import { LoadingBlock, ErrorBlock, TerminalErrorBlock } from "@/components/StateBlock";
import { ApiError } from "@/lib/apiError";
import {
  ReplayTransport,
  ReplayMoveList,
  REPLAY_SPEEDS,
} from "@/components/ReplayControls";
import {
  replayMoveCount,
  replayStateAt,
  replayMoments,
  nextMoment,
  isReadableReplay,
} from "@/lib/game/replay";
import { uiFeedback } from "@/lib/device/feedback";
import { useTranslation } from "@/lib/i18n";
import { useAuth } from "@/context/AuthContext";

/** A replay has no actions; the table's handlers are wired to nothing. */
const NOOP = () => {};

/** Gap between moves when a replay plays itself: one combination read, and a whole round not a sitting. */
const STEP_MS = 1200;

/**
 * Every state that draws no table: the menus' own header carries the way out,
 * since this screen is opened from a table and a spectator with no control has
 * only the rail's knob left, which is the table's rather than the replay's.
 */
function ReplayShell({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <MenuLayout centered={false}>
      <ScreenHeader title={t("replay.title")} backLabel={t("replay.back")} />
      <MenuCard grow>
        <View style={styles.stateBody}>{children}</View>
      </MenuCard>
    </MenuLayout>
  );
}

export default function ReplayScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const [index, setIndex] = useState(-1);
  // Every mover but a step forward and playback is a scrub, which the table shows without a move's feedback.
  const [scrubbed, setScrubbed] = useState(false);
  const [playRequested, setPlayRequested] = useState(false);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [movesOpen, setMovesOpen] = useState(false);

  const { data, isError, isLoading, error, refetch } = useApi(queryKey("replays/:id", { id: id ?? "" }), {
    enabled: !!id,
  });
  const replay = data && isReadableReplay(data) ? data : null;
  const gone = error instanceof ApiError && error.status === 404 && error.payload?.code === "REPLAY_NOT_FOUND";

  const total = replay ? replayMoveCount(replay) : 0;
  const atEnd = index >= total - 1;
  const speed = REPLAY_SPEEDS[speedIndex];
  // The last move stops playback, and it does so in render: a request still
  // standing when the tape runs out is not playing, so the transport shows
  // play rather than a pause that moves nothing.
  const playing = playRequested && !atEnd;

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      setScrubbed(false);
      setIndex((i) => i + 1);
    }, STEP_MS / speed);
    return () => clearTimeout(timer);
  }, [playing, index, speed]);

  const clamp = useCallback((next: number) => Math.max(-1, Math.min(next, total - 1)), [total]);

  /**
   * A drag reports continuously, so this is the one mover with no haptic —
   * one tick per frame across the bar is a buzz, not feedback.
   */
  const scrubTo = useCallback(
    (next: number) => {
      setPlayRequested(false);
      setScrubbed(true);
      setIndex(clamp(next));
    },
    [clamp]
  );

  const goTo = useCallback(
    (next: number) => {
      scrubTo(next);
      uiFeedback("selection");
    },
    [scrubTo]
  );

  const step = useCallback(
    (delta: number) => {
      setPlayRequested(false);
      setScrubbed(delta !== 1);
      setIndex((i) => clamp(i + delta));
      uiFeedback("selection");
    },
    [clamp]
  );

  const restart = useCallback(() => goTo(-1), [goTo]);

  // A player who deleted their account is erased from the stored seat, which
  // keeps no wording of its own (server/http/deleteAccount.ts). The label is
  // supplied here so it is in the reader's language rather than the language
  // the round happened to be played in.
  const named = useMemo(
    () =>
      replay
        ? {
            ...replay,
            seats: replay.seats.map((s) => ({ ...s, name: s.name || t("replay.deletedPlayer") })),
          }
        : null,
    [replay, t]
  );

  const mySeat = named?.seats.find((s) => s.userId === user?.id)?.seatIndex;
  const viewerSeat = mySeat ?? 0;
  const watching = mySeat === undefined;

  const moments = useMemo(() => (named ? replayMoments(named) : []), [named]);

  const state = useMemo(
    () => (named ? replayStateAt(named, index) : null),
    [named, index]
  );

  if (isLoading) {
    return (
      <ReplayShell>
        <LoadingBlock label={t("replay.loadingA11yLabel")} />
      </ReplayShell>
    );
  }

  const refreshFailure =
    isError && !gone ? (
      <ErrorBlock
        stale={replay !== null}
        title={t("replay.loadFailedTitle")}
        retry={{ label: t("common.retry"), a11yLabel: t("replay.retryA11yLabel"), onPress: () => refetch() }}
      />
    ) : null;

  if (refreshFailure && !replay) {
    return <ReplayShell>{refreshFailure}</ReplayShell>;
  }

  // A replay that arrived unreadable is a replay that is unavailable.
  if (gone || !state || !named) {
    return (
      <ReplayShell>
        <TerminalErrorBlock title={t("replay.loadErrorTitle")} body={t("replay.loadErrorBody")} />
      </ReplayShell>
    );
  }

  return (
    <GameTable
      gameState={state}
      viewerSeat={viewerSeat}
      spectating
      scrubbed={scrubbed}
      onPlay={NOOP}
      onPass={NOOP}
      onQuit={leaveScreen}
      onExchangeGive={NOOP}
      banners={refreshFailure}
      dock={
        <ReplayTransport
          index={index}
          total={total}
          moments={moments}
          playing={playing}
          speed={speed}
          movesOpen={movesOpen}
          onScrub={scrubTo}
          onStep={step}
          onRestart={restart}
          onTogglePlay={() => {
            setPlayRequested((p) => !p);
            uiFeedback("selection");
          }}
          onCycleSpeed={() => {
            setSpeedIndex((i) => (i + 1) % REPLAY_SPEEDS.length);
            uiFeedback("selection");
          }}
          onJump={() => {
            const moment = nextMoment(moments, index);
            if (moment) goTo(moment.index);
          }}
          onQuit={leaveScreen}
          onToggleMoves={() => {
            setMovesOpen((open) => !open);
            uiFeedback("selection");
          }}
          t={t}
        />
      }
      overlays={(veiled) =>
        movesOpen ? (
          <ReplayMoveList
            replay={named}
            index={index}
            onJumpTo={goTo}
            onClose={() => setMovesOpen(false)}
            viewerSeat={viewerSeat}
            watching={watching}
            t={t}
            veiled={veiled}
          />
        ) : null
      }
    />
  );
}

const styles = StyleSheet.create({
  stateBody: { flexGrow: 1, justifyContent: "center" },
});
