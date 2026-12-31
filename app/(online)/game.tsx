// Online game screen — a thin adapter over the shared <GameTable>.
//
// Everything visual lives in components/GameTable.tsx. What is left here is
// exactly what is true online and nowhere else: server acknowledgement of a
// play, reactions and phrases, the end-of-match board's rematch vote, and the connection-loss
// states (reconnect notice, a player leaving, a failed rejoin).

import React, { useCallback, useEffect, useState } from "react";
import { useSeatBackGuard } from "@/context/useSeatBackGuard";
import { View, Text, StyleSheet } from "react-native";
import { router } from "expo-router";
import { leaveNavigation } from "@/context/onlineRouting";
import {
  useOnlineConnection,
  useOnlineExchange,
  useOnlineMatch,
  useOnlineRoom,
  useOnlineTable,
  useOnlineTurnClock,
  useServerError,
} from "@/context/onlineGameHooks";
import { useAuth } from "@/context/AuthContext";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { PlayerSheet } from "@/components/table/settingsSheetSlot";
import type { PlayerStep } from "@/components/PlayerMenu";
import { atTable, GameTable } from "@/components/gameTableSlot";
import { useTableChoices } from "@/context/SettingsContext";
import type { TablePerson } from "@/components/GameTable";
import { returnFocusToMenu } from "@/components/table/useTableKeys";
import { linkNote } from "@/components/table/connectionNote";
import { MatchStopped } from "@/components/table/MatchStopped";
import type { MatchRating } from "@/components/table/matchBoard";
import { provisionalLeft } from "@/lib/game/rating";
import { vacatedOf } from "@/shared/protocol";
import {
  FloatingReactions,
  ReactionPanel,
  ReactionTrigger,
} from "@/components/ReactionLayer";
import { riseInto } from "@/components/rooms/flightPlan";
import { fromTable } from "@/components/table/leftTable";
import { MenuButton } from "@/components/MenuButton";
import type { HomeMode } from "@/components/homeMenuModel";
import { RoomModeProvider } from "@/components/roomMode";
import { RoomWait } from "@/components/RoomWait";
import { FontSize, Spacing, Type, Layer } from "@/lib/theme";
import { uiFeedback } from "@/lib/device/feedback";
import { useTranslation } from "@/lib/i18n";
import { useBlockedIds } from "@/lib/queries";
import { useCatchUp } from "@/lib/useOwnLink";
import { useMatchTeaches } from "@/context/useMatchTeaches";
import { useLiveMatchAwake } from "@/lib/device/keepAwake";

/**
 * The veiled wrapper below opens a stacking context, so the 100 and 300 its
 * layers carry stop competing with the game table's own children (the felt at
 * 0 up to the banner band at 50) and order only among themselves. The group
 * therefore has to state its own place above them, rather than inherit one
 * from where it sits in the tree.
 */
const OVERLAY_LAYER_Z = Layer.overlay;

const ROOM_KEY = "murlan-table-room";
/** The browser tab's own memory: what a page loaded again was drawn as. An app is never loaded again on its table. */
function tab(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    // Where a browser blocks what a site stores, asking for it throws.
    return null;
  }
}

/** The way the room this table belongs to is played: until the server says, as it was when the page was loaded again, and once it has, what it said last: a table being left has no room any more. */
function useRoom(): HomeMode {
  const { room, isSpectator } = useOnlineRoom();
  // Whoever watches came in by a code, out of the friends' room.
  const said = isSpectator || (room && !room.autoStart) ? "friends" : room && "online";
  const [last, setLast] = useState<HomeMode>(() => (tab()?.getItem(ROOM_KEY) === "friends" ? "friends" : "online"));
  if (said && said !== last) setLast(said);
  useEffect(() => {
    if (said) tab()?.setItem(ROOM_KEY, said);
  }, [said]);
  return said ?? last;
}

function OnlineGameScreen() {
  const { t, translateServerPayload } = useTranslation();
  const { user } = useAuth();
  const {
    gameState,
    mySeatIndex,
    playCards,
    pass,
    sendReaction,
    sendPhrase,
    disconnectedSeats,
    autoPassed,
    trickId,
    leftTable,
    reclaimSeat,
  } = useOnlineTable();
  const { turnRemainingMs, turnDeadlineMs } = useOnlineTurnClock();
  const { room, isSpectator, entrySource, leaveRoom: giveUpSeat } = useOnlineRoom();
  const mode = useRoom();
  const {
    pill,
    reconnectNotice,
    playerLeft,
    retryConnection,
    ownLink,
  } = useOnlineConnection();
  const {
    matchState,
    cumulativeScores,
    placementPoints,
    placementPointsCurrent,
    ratingDeltas,
    roundRecorded,
    ratingsAfter,
    unlocked,
    rematchVoteState,
    endMatchVoteState,
    voteRematch,
    voteToEndMatch,
  } = useOnlineMatch();

  const { exchangeAnnouncing, exchangeAnnounceData, giveExchangeCard, acknowledgeExchange } =
    useOnlineExchange();

  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);

  const [person, setPerson] = useState<TablePerson | null>(null);
  const [personStep, setPersonStep] = useState<PlayerStep | null>(null);

  const blocked = useBlockedIds();
  const { focusMode } = useTableChoices();
  const catchUp = useCatchUp(ownLink, gameState);
  const error = useServerError("table");

  // Every hook must run unconditionally, before the `if (!gameState)` guard below.

  // Everybody left, or everyone agreed to stop, before anybody had a point: there is no result to show.
  const pointless = Object.values(cumulativeScores).every((points) => points === 0);
  const uncounted = matchState.over && pointless;
  // The table is closed once somebody has walked out, whatever is missing to the target.
  const matchOver = matchState.over || (playerLeft !== null && placementPointsCurrent);
  const matchIsOver = matchOver || uncounted;
  useMatchTeaches(matchOver && !uncounted && !isSpectator);
  const leaveRoom = useCallback(
    (to?: "menu") =>
      fromTable(() => {
        if (to === "menu") riseInto(mode);
        giveUpSeat(to);
      }),
    [giveUpSeat, mode]
  );
  // A match already decided, or only watched, is left without a question: there is nothing to discard.
  const requestLeave = useCallback(
    () =>
      matchIsOver || isSpectator
        ? leaveRoom()
        : setConfirming({
            title: t("onlineGame.quitConfirmTitle"),
            body: t(pointless ? "onlineGame.quitConfirmNoPoints" : "onlineGame.quitConfirmBody"),
            cancelLabel: t("common.cancel"),
            confirmLabel: t("onlineGame.quitConfirmConfirm"),
            destructive: true,
            onConfirm: leaveRoom,
            onDismiss: returnFocusToMenu,
          }),
    [matchIsOver, isSpectator, pointless, t, leaveRoom]
  );

  // Off only once the table is gone: leaveRoom clears `gameState` before the router leaves,
  // and a guard left on during that `router.dismissTo` would hold the player here.
  useSeatBackGuard(!!gameState, requestLeave);
  useLiveMatchAwake(!!gameState && !gameState.roundOver && !matchIsOver);

  // No state yet: the first `game:state` is either still in flight or was never
  // coming, because the request that would have produced it was refused. The
  // two are indistinguishable from here, so the screen offers what is right
  // either way — a way off it.
  if (!gameState) {
    return (
      <RoomWait room={mode}>
        <Text style={styles.connectingText}>{t("onlineGame.connecting")}</Text>
        <View style={styles.connectingAction}>
          <MenuButton
            label={t("onlineGame.backToLobby")}
            variant="secondary"
            onPress={() => {
              const exit = leaveNavigation({ roomId: room?.roomId ?? null, hasGame: false }, entrySource);
              leaveRoom();
              if (exit) router[exit.kind](exit.to);
            }}
          />
        </View>
      </RoomWait>
    );
  }

  // In the same place whichever is returned, so a report half written outlives the table, and before the table, whose own
  // return of focus to the hand would otherwise be what the dialog goes back to.
  const personSheet = person && <PlayerSheet key={person.id} player={person} step={personStep} onStep={setPersonStep} onDismiss={returnFocusToMenu} />;

  if (uncounted) {
    const gone = playerLeft?.seatIndex ?? null;
    return (
      <RoomModeProvider mode={mode}>
        {personSheet}
        <MatchStopped
          seats={gameState.players.map(({ name, type }, seat) => ({ name, type, vacated: vacatedOf(gameState.players[seat]) }))}
          gone={gone}
          sentence={playerLeft ? t("onlineGame.playerLeftBody", { name: playerLeft.username }) : t("onlineGame.agreedEndBody")}
          onHome={() => leaveRoom("menu")}
        />
      </RoomModeProvider>
    );
  }

  // "A seat has been vacated" (docs/product/GAME-RULES.md § Decisions) — the vote is offered while
  // any seat is currently vacated, matching the server's own gate
  // (NO_VACANCY_TO_END) so the button never outlives what the server allows.
  const anyVacatedSeat = gameState.players.some(vacatedOf);

  const myUserId = user?.id ?? "";
  const people = gameState.players.flatMap((player, seat) => {
    const id = player.userId;
    return id && id !== myUserId && !vacatedOf(player) ? [{ id, username: player.name, seat }] : [];
  });
  const hasVotedToEndMatch = endMatchVoteState?.votes.includes(myUserId) ?? false;

  const viewerSeat = isSpectator ? 0 : mySeatIndex;
  const roundOnTable = gameState.roundOver && placementPointsCurrent && !matchOver;
  const myDelta = isSpectator ? undefined : ratingDeltas[myUserId];
  const myRating = ratingsAfter[myUserId];
  // `continues` is false for a match the server closed unscored, which is unrecorded for a
  // reason other than bots.
  const matchDelta = myRating?.matchDelta ?? (matchState.roundsPlayed === 1 ? myDelta : undefined);
  const matchRating: MatchRating | undefined =
    matchDelta !== undefined || (myDelta !== undefined && myRating)
      ? {
          delta: matchDelta,
          rating: myRating?.rating,
          provisionalLeft: myRating && provisionalLeft(myRating),
        }
      : !isSpectator && !roundRecorded && matchState.continues
        ? { notRecorded: true }
        : !isSpectator && room?.autoStart && room.rankedFor?.includes(myUserId) === false
          ? { notRanked: true }
          : undefined;
  const nextRoundVotes = rematchVoteState?.votes ?? [];
  const voteLeftMs = rematchVoteState?.remainingMs;
  const votedNext = nextRoundVotes.includes(myUserId);
  const voteRematchNow = (wants = true) => {
    uiFeedback("medium");
    voteRematch(wants);
  };

  return (
    <RoomModeProvider mode={mode}>
    {personSheet}
    <GameTable
      gameState={gameState}
      matchOver={matchOver}
      matchWinners={matchState.winners}
      // Until `game:round_over` lands, `placementPoints` still holds the last round's, and the table decides this one's outcome on them.
      placementPoints={placementPointsCurrent ? placementPoints : undefined}
      matchScore={{ scores: cumulativeScores, target: matchState.target, single: matchState.length === "single" }}
      matchActions={
        placementPointsCurrent
          ? {
              onHome: () => (matchOver ? leaveRoom("menu") : requestLeave()),
              // A watcher votes for nothing.
              again: !matchState.continues || playerLeft !== null ? null : isSpectator ? undefined
                : {
                    testID: "btn-rivincita",
                    onPress: () => voteRematchNow(!votedNext),
                    tally: {
                      voted: votedNext,
                      votes: nextRoundVotes.length,
                      total: rematchVoteState?.total ?? gameState.players.length,
                    },
                  },
            }
          : undefined
      }
      matchRating={matchRating}
      unlocked={unlocked}
      // A spectator holds no seat, so the table is drawn from seat 0 and told
      // it is being watched. Every hand arrives blank from the server either way.
      viewerSeat={viewerSeat}
      spectating={isSpectator}
      watchers={isSpectator ? 0 : gameState.watchers}
      watcher={user?.username}
      disconnectedSeats={disconnectedSeats}
      onPlay={playCards}
      onPass={pass}
      onExchangeGive={giveExchangeCard}
      onQuit={requestLeave}
      turnTimer={{
        seconds: turnRemainingMs / 1000,
        resetKey: String(turnDeadlineMs ?? ""),
        table: "online",
        // No onExpire: the server auto-passes, the client only shows the clock.
      }}
      exchangeAnnouncement={{
        visible: exchangeAnnouncing,
        data: exchangeAnnounceData,
        onDismiss: acknowledgeExchange,
      }}
      railExtra={isSpectator ? undefined : (knob, tray) => <ReactionTrigger tray={tray} {...knob} />}
      people={{
        players: people,
        onOpen: (player) => {
          setPerson(player);
          setPersonStep("menu");
        },
      }}
      error={error}
      ownLink={ownLink}
      catchUp={catchUp}
      connection={linkNote(pill, reconnectNotice?.payload ?? null, { t, translateServerPayload, retry: retryConnection })}
      autoPassed={autoPassed}
      trickId={trickId}
      endMatchVote={
        anyVacatedSeat && !gameState.roundOver && !isSpectator
          ? {
              voted: hasVotedToEndMatch,
              votes: endMatchVoteState?.votes.length ?? 0,
              total: endMatchVoteState?.total ?? gameState.players.length,
              onPress: () => {
                uiFeedback("medium");
                if (hasVotedToEndMatch) {
                  voteToEndMatch(false);
                  return;
                }
                setConfirming({
                  title: t("game.endMatchConfirmTitle"),
                  body: t("game.endMatchVoteHint"),
                  cancelLabel: t("common.cancel"),
                  confirmLabel: t("game.endMatchConfirmAction"),
                  destructive: true,
                  onConfirm: () => voteToEndMatch(true),
                  onDismiss: returnFocusToMenu,
                });
              },
            }
          : null
      }
      leftTable={
        leftTable ? { reclaiming: leftTable === "reclaiming", onReclaim: reclaimSeat, onLeave: leaveRoom } : null
      }
      roundVote={
        roundOnTable && !leftTable
          ? {
              voted: votedNext,
              votes: nextRoundVotes.length,
              total: rematchVoteState?.total ?? gameState.players.length,
              onPress: () => voteRematchNow(),
              deadline:
                voteLeftMs === undefined
                  ? undefined
                  : { seconds: voteLeftMs / 1000, resetKey: String(rematchVoteState?.deadlineMs ?? "") },
            }
          : null
      }
      overlays={(veiled, layout, stage, tray, stands) => (
        <>
          {/* A <Modal> renders above the settings sheet rather than behind it,
              so the veil would take away the confirmation the sheet just
              asked for. */}
          <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />

          {/* One veil for the whole slot: these are siblings of the table, and
              a layer added here later is behind the sheet by construction
              rather than by being remembered. */}
          <View
            style={[StyleSheet.absoluteFill, { zIndex: OVERLAY_LAYER_Z }]}
            pointerEvents="box-none"
            {...veiled}
          >
            <FloatingReactions
              blocked={blocked}
              hidden={focusMode}
              viewerSeat={viewerSeat}
              playerCount={gameState.players.length}
              watching={isSpectator}
              layout={layout}
              stage={stage}
              stands={stands}
            />

            {tray.open && (
              <ReactionPanel
                layout={layout}
                onSelect={(emoji) => {
                  uiFeedback("light");
                  sendReaction(emoji);
                }}
                onSay={(phrase) => {
                  uiFeedback("light");
                  sendPhrase(phrase);
                }}
                onClose={tray.close}
              />
            )}
          </View>
        </>
      )}
    />
    </RoomModeProvider>
  );
}

/** Keeps the lone button off the screen edges in landscape, where it is the
 *  full width of a phone lying down. */
const CONNECTING_ACTION_W = 280;

export default atTable(OnlineGameScreen, useRoom);

const styles = StyleSheet.create({
  connectingText: {
    ...Type.body,
    fontSize: FontSize.md,
    textAlign: "center",
    paddingHorizontal: Spacing.xl,
  },
  connectingAction: { width: CONNECTING_ACTION_W, maxWidth: "100%" },
});
