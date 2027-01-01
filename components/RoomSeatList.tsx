import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PlayerMenu } from "@/components/PlayerMenu";
import { figuresAt, TEAM_SLOTS } from "@/components/parts/figureModel";
import { Slab } from "@/components/parts/Slab";
import { KEY_W, KEY_WORDS, Places, type PlaceView } from "@/components/rooms/Places";
import { waitingLayout } from "@/components/rooms/placesLayout";
import { useChosenFigures } from "@/lib/chosenFigures";
import { A11yStatus, a11yHidden } from "@/lib/a11y";
import { useTextRoom } from "@/components/textRoom";
import { tallRoom } from "@/components/textRoomModel";
import { useOrientedWindow } from "@/lib/device/orientation";
import { BOT_PERSONALITIES, botSeatNames, difficultyLabelKey, getBotPersonality, type BotPersonalityId } from "@/lib/game/botPersonalities";
import { TEAMS_PLAYER_COUNT, teamForSeat, type GameMode } from "@/lib/game/gameEngine";
import { Enamel, Font, IconSize, Menu, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { isBotSeatKey } from "@/lib/game/botSeat";
import { useTranslation } from "@/lib/i18n";
import type { WireRoomState } from "@/shared/protocol";
import { uiFeedback } from "@/lib/device/feedback";

/**
 * A hold lapses *before* the timer that drops it fires, never on the same
 * millisecond: an equal comparison would leave the seat held and disarm the
 * only thing that was going to look again.
 */
const HOLD_LAPSE_MARGIN_MS = 1;

interface SeatHoldView {
  seatIndex: number;
  username: string;
  /** As the server measured it when it sent the room, not a wall-clock time. */
  expiresInMs: number;
}

export interface RoomSeatListProps {
  maxSeats: number;
  gameMode: string;
  players: WireRoomState["players"];
  hostUserId: string | null;
  myUserId?: string;
  seatHolds?: SeatHoldView[];
  /** Bots will take what is empty at the start: each one's key makes them all play better or worse. */
  bots?: { personality: BotPersonalityId; onChange: (id: BotPersonalityId) => void } | null;
  /** Who an empty place is for, said under it. */
  taker?: string;
  /** The key under an empty place. */
  onInvite?: () => void;
  /** Strangers are being looked for. */
  seeking?: boolean;
  /** Friends close a chain between them. */
  linked?: boolean;
}

/** The key about a player who has a word beside it. */
const MORE_ASPECT = 1.5;

const nextPersonality = (id: BotPersonalityId): BotPersonalityId => BOT_PERSONALITIES[(BOT_PERSONALITIES.findIndex((p) => p.id === id) + 1) % BOT_PERSONALITIES.length].id;

/**
 * The room's seats: who is in them, which team they are on, and which of the
 * empty ones are being held for a friend who has been invited.
 *
 * The hold is dropped on this side as well as the server's. The server refuses
 * the seat the moment the invite ages out, and a lobby still promising it to a
 * name is the room contradicting itself.
 */
export function RoomSeatList({
  maxSeats,
  gameMode,
  players,
  hostUserId,
  myUserId,
  seatHolds,
  bots = null,
  taker,
  onInvite,
  seeking = false,
  linked = false,
}: RoomSeatListProps) {
  const { t } = useTranslation();
  // How far into this list's own lifetime the lapsed ones reach. The server
  // sends each hold as a duration, so keeping the threshold in those same units
  // means nothing here has to turn one into a wall-clock time — which render
  // must not read.
  const [lapsedMs, setLapsedMs] = useState(0);
  const arrivedAtRef = useRef(0);

  const [shownHolds, setShownHolds] = useState(seatHolds);
  if (seatHolds !== shownHolds) {
    setShownHolds(seatHolds);
    setLapsedMs(0);
  }

  // Declared before the scheduler below, which measures against it: effects run
  // in declaration order, so the arrival is recorded before anything reads it.
  useEffect(() => {
    arrivedAtRef.current = Date.now();
  }, [seatHolds]);

  useEffect(() => {
    const soonest = Math.min(
      ...(seatHolds ?? []).filter((hold) => hold.expiresInMs > lapsedMs).map((h) => h.expiresInMs)
    );
    if (!Number.isFinite(soonest)) return;
    // Everything already past, not just the one this timer was set for: a
    // backgrounded tab comes back with several holds lapsed at once, and the
    // clock is what says how many.
    const timer = setTimeout(
      () => setLapsedMs(Math.max(soonest, Date.now() - arrivedAtRef.current)),
      Math.max(0, arrivedAtRef.current + soonest - Date.now()) + HOLD_LAPSE_MARGIN_MS
    );
    return () => clearTimeout(timer);
  }, [seatHolds, lapsedMs]);

  const seatedRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const seated = new Set(players.map((p) => `${p.seatIndex}:${p.userId}`));
    const before = seatedRef.current;
    seatedRef.current = seated;
    if (!before) return;
    const filled = [...seated].filter((seat) => !before.has(seat)).length;
    if (filled > 0) uiFeedback("seatFill");
    if (filled > 0 && seated.size >= maxSeats) uiFeedback("roomFull");
  }, [players, maxSeats]);

  const layout = tallRoom(waitingLayout(useOrientedWindow(), useSafeAreaInsets()), useTextRoom());
  const { k, places: at } = layout;
  const mode = gameMode as GameMode;
  const teams = mode === "teams" && maxSeats === TEAMS_PLAYER_COUNT;
  const seated = Array.from({ length: maxSeats }, (_, seatIndex) => players.find((p) => p.seatIndex === seatIndex));
  const filling = bots ? botSeatNames(seated.filter((player) => !player).map(() => bots.personality)) : [];
  const names = seated.map((player) => player?.username ?? filling.shift());
  const known = names.flatMap((name, seat) => (name ? [{ name, seat, type: seated[seat] ? ("human" as const) : ("bot" as const) }] : []));
  const looks = figuresAt(known, useChosenFigures());
  const lookAt = (seat: number) => looks[known.findIndex((one) => one.seat === seat)];
  const size = Math.max(KEY_WORDS.floor, KEY_WORDS.size * k);

  const lost = players.filter(({ away }) => away).map(({ username }) => `${username}: ${t("seat.offline")}`);

  return (
    <>
      <A11yStatus label={lost.join(". ")} />
      <Places
        layout={layout}
        slots={teams ? TEAM_SLOTS : undefined}
        pairs={teams}
        seeking={seeking}
        linked={linked}
        places={seated.map((player, seatIndex): PlaceView => {
          const heldFor = player
            ? undefined
            : (seatHolds ?? []).find((hold) => hold.seatIndex === seatIndex && hold.expiresInMs > lapsedMs)?.username;
          const name = names[seatIndex];
          const seat = {
            id: `${seatIndex}:${player?.userId ?? (bots ? "bot" : "")}`,
            testID: `room-seat-${seatIndex}`,
            // The engine's own rule rather than a copy of it: a teams room of
            // anything but four seats has no 2-v-2 to split into.
            team: teamForSeat(seatIndex, maxSeats, mode) ?? undefined,
          };
          if (!player && bots && name) {
            const { difficulty } = getBotPersonality(bots.personality);
            const level = t(difficultyLabelKey(difficulty));
            return {
              ...seat,
              player: { name, look: lookAt(seatIndex), difficulty },
              words: name,
              press: { label: t("lobby.difficultyA11yLabel", { name, difficulty: level }), words: level, feedback: "selection", onPress: () => bots.onChange(nextPersonality(bots.personality)) },
            };
          }
          if (!player) {
            return {
              ...seat,
              held: !!heldFor,
              words: heldFor ? t("room.seatHeldFor", { username: heldFor }) : taker,
              a11yLabel: heldFor || taker ? undefined : t("room.waitingSeat"),
              press: onInvite && !heldFor ? { label: t("room.invite"), words: t("room.invite"), onPress: onInvite } : undefined,
            };
          }
          const hosts = hostUserId === player.userId;
          const mine = player.userId === myUserId;
          const words = player.username;
          // Under the name, never on its end, where a long name cuts it off.
          const badge = [hosts && t("room.hostBadge"), mine && t("room.youSuffix").trim()].filter(Boolean).join(" ");
          const offline = player.away ? t("seat.offline") : undefined;
          return {
            ...seat,
            player: { name: player.username, look: lookAt(seatIndex) },
            words,
            away: offline,
            a11yLabel: [words, badge, offline].filter(Boolean).join(". "),
            foot: (
              <>
                {badge && (
                  <Text style={[styles.note, { fontSize: size, flexShrink: mine ? 1 : 0 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE} {...a11yHidden()}>
                    {badge}
                  </Text>
                )}
                {!mine && !isBotSeatKey(player.userId) && (
                  <PlayerMenu
                    player={{ id: player.userId, username: player.username }}
                    menuStyle={styles.menu}
                    opener={
                      <Slab k={k} style={[styles.more, { width: badge ? at.keyH * MORE_ASPECT : at.w * KEY_W, height: at.keyH }]}>
                        <Ionicons name="ellipsis-horizontal-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />
                      </Slab>
                    }
                  />
                )}
              </>
            ),
          };
        })}
      />
    </>
  );
}

const styles = StyleSheet.create({
  menu: { justifyContent: "center" },
  more: { alignItems: "center", justifyContent: "center" },
  note: { fontFamily: Font.small, color: Menu.line },
});
