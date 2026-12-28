// Replay screen — a third thin adapter over the shared <GameTable>.
//
// It holds one number, the move index, and derives the whole table from it.
// The table is given `spectating`, which is exactly right: a replay has no
// seat and no hand, so every seat draws face-down and no action button exists.

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { queryKey, useApi } from "@/lib/queries";
import { GameTable } from "@/components/GameTable";
import { PageShell } from "@/components/PageShell";
import { leaveScreen } from "@/lib/goHome";
import { LoadingBlock, Stopped } from "@/components/PageState";
import { ErrorBlock } from "@/components/StateBlock";
import { ApiError } from "@/lib/apiError";
import {
  ReplayTransport,
  ReplayMoveList,
  useTransportSize,
  REPLAY_SPEEDS,
} from "@/components/ReplayControls";
import {
  replayMoveCount,
  replayStateAt,
  replayMoments,
  isReadableReplay,
  type ReplayDto,
} from "@/lib/game/replay";
import type { GameState } from "@/lib/game/gameEngine";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { handCountOf } from "@/shared/protocol";
import { useAuth } from "@/context/AuthContext";

/** A replay has no actions; the table's handlers are wired to nothing. */
const NOOP = () => {};

/** Gap between moves when a replay plays itself: one combination read, and a whole round not a sitting. */
const STEP_MS = 1200;

/** The table's seats with the place of each that is out by now, which is its medal. */
function placed<S extends GameState>(replay: ReplayDto, state: S): S {
  return {
    ...state,
    players: state.players.map((player, seat) => {
      const place = replay.finishingOrder.indexOf(player.id);
      return handCountOf(player) === 0 && place >= 0 ? { ...player, finishPosition: place + 1 } : player;
    }),
  };
}

export function ReplayView() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const [index, setIndex] = useState(-1);
  // Every mover but a step forward and playback is a scrub, which the table shows without a move's feedback.
  const [scrubbed, setScrubbed] = useState(false);
  const reduceMotion = usePrefersReducedMotion();
  // It opens running; under reduced motion nothing moves until it is asked to.
  const [playAsked, setPlayRequested] = useState<boolean | null>(null);
  const playRequested = playAsked ?? !reduceMotion;
  const [speedIndex, setSpeedIndex] = useState(0);
  const [movesOpen, setMovesOpen] = useState(false);
  const { h: barH, margin, moves: movesPlace } = useTransportSize();
  const moves = movesOpen ? movesPlace : { w: 0, over: false };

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
    if (!playing || !replay) return;
    const timer = setTimeout(() => {
      setScrubbed(false);
      setIndex((i) => i + 1);
    }, STEP_MS / speed);
    return () => clearTimeout(timer);
  }, [playing, index, speed, replay]);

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


  const step = useCallback(
    (delta: number) => {
      setPlayRequested(false);
      setScrubbed(delta !== 1);
      setIndex((i) => clamp(i + delta));
    },
    [clamp]
  );

  const restart = useCallback(() => scrubTo(-1), [scrubTo]);

  const togglePlay = () => {
    if (atEnd) restart();
    setPlayRequested(!playing);
  };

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
    () => (named ? placed(named, replayStateAt(named, index)) : null),
    [named, index]
  );

  if (isLoading) {
    return (
      <PageShell title={t("replay.title")} backLabel={t("replay.back")}>
        <LoadingBlock label={t("replay.loadingA11yLabel")}>
          <View />
        </LoadingBlock>
      </PageShell>
    );
  }

  const refreshFailure =
    isError && !gone ? (
      <ErrorBlock
        page
        stale={replay !== null}
        title={t("replay.loadFailedTitle")}
        retry={{ label: t("common.retry"), a11yLabel: t("replay.retryA11yLabel"), onPress: () => refetch() }}
      />
    ) : null;

  if (refreshFailure && !replay) {
    return <PageShell title={t("replay.title")} backLabel={t("replay.back")}>{refreshFailure}</PageShell>;
  }

  // A replay that arrived unreadable is a replay that is unavailable.
  if (gone || !state || !named) {
    return (
      <PageShell title={t("replay.title")} backLabel={t("replay.back")}>
        <Stopped title={t("replay.loadErrorTitle")} body={t("replay.loadErrorBody")} />
      </PageShell>
    );
  }

  return (
    <GameTable
      gameState={state}
      viewerSeat={viewerSeat}
      spectating
      scrubbed={scrubbed}
      laid={scrubbed ? state.trick : undefined}
      onPlay={NOOP}
      onPass={NOOP}
      onQuit={leaveScreen}
      onExchangeGive={NOOP}
      banners={refreshFailure}
      dock={{ h: barH, margin, bar: (
        <ReplayTransport
          index={index}
          total={total}
          moments={moments}
          playing={playing}
          atEnd={atEnd}
          speed={speed}
          movesOpen={movesOpen}
          onScrub={scrubTo}
          onStep={step}
          onTogglePlay={togglePlay}
          onCycleSpeed={() => setSpeedIndex((i) => (i + 1) % REPLAY_SPEEDS.length)}
          onToggleMoves={() => setMovesOpen((open) => !open)}
          t={t}
        />
      ),
        side: moves.over ? 0 : moves.w,
        aside: movesOpen && (
          <ReplayMoveList
            replay={named}
            index={index}
            onJumpTo={scrubTo}
            onClose={() => setMovesOpen(false)}
            viewerSeat={viewerSeat}
            watching={watching}
            w={moves.w}
            over={moves.over}
            t={t}
          />
        ),
      }}
    />
  );
}
