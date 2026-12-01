import React, { useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import Animated from "react-native-reanimated";
import { Avatar } from "@/components/Avatar";
import { PlayerMenu } from "@/components/PlayerMenu";
import { teamForSeat } from "@/lib/game/gameEngine";
import { isBotSeatKey } from "@/lib/game/botSeat";
import { Colors, Spacing, Radius, FontSize, Type } from "@/lib/theme";
import { ListDivider } from "@/components/HistoryRow";
import { useTranslation } from "@/lib/i18n";
import { uiFeedback } from "@/lib/device/feedback";
import { useEntrance } from "@/lib/useEntrance";

const TEAM_COLORS = { A: Colors.gold, B: Colors.info };
const TEAM_CHIP = 22;

const SEAT_ROW_H = 48;
const SEAT_ROW_H_COMPACT = 36;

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
  players: { seatIndex: number; userId: string; username: string }[];
  hostUserId: string | null;
  myUserId?: string;
  seatHolds?: SeatHoldView[];
  isLandscape: boolean;
}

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
  isLandscape,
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

  const rowHeight = isLandscape ? SEAT_ROW_H_COMPACT : SEAT_ROW_H;
  const gap = isLandscape ? Spacing.sm : Spacing.cosy;

  return (
    <View>
      {Array.from({ length: maxSeats }, (_, seatIndex) => {
        const player = players.find((p) => p.seatIndex === seatIndex);
        // The engine's own rule rather than a copy of it: a teams room of
        // anything but four seats has no 2-v-2 to split into.
        const team = teamForSeat(seatIndex, maxSeats, gameMode as "teams" | "free_for_all");
        const heldFor = player
          ? undefined
          : (seatHolds ?? []).find(
              (hold) => hold.seatIndex === seatIndex && hold.expiresInMs > lapsedMs
            )?.username;
        return (
          <React.Fragment key={`${seatIndex}:${player?.userId ?? ""}`}>
            {seatIndex > 0 && <ListDivider />}
            <SeatRow seatIndex={seatIndex} style={[styles.seatRow, { height: rowHeight }]}>
              <Avatar name={player?.username} size={isLandscape ? "sm" : "md"} bot={!!player && isBotSeatKey(player.userId)} />
              {player ? (
                <View style={[styles.slotInfo, { marginLeft: gap }]}>
                  <Text style={styles.slotName} numberOfLines={1}>
                    {player.username}
                    {player.userId === myUserId ? t("room.youSuffix") : ""}
                  </Text>
                  {hostUserId === player.userId && (
                    <Text style={[styles.hostBadge, isLandscape && styles.hostBadgeCompact]}>
                      {t("room.hostBadge")}
                    </Text>
                  )}
                </View>
              ) : (
                <Text
                  style={[heldFor ? styles.slotHeld : styles.slotWaiting, { marginLeft: gap }]}
                  numberOfLines={1}
                >
                  {heldFor ? t("room.seatHeldFor", { username: heldFor }) : t("room.waitingSeat")}
                </Text>
              )}
              {team && (
                <View style={[styles.teamChip, { borderColor: TEAM_COLORS[team] }]}>
                  <Text style={[styles.teamBadge, { color: TEAM_COLORS[team] }]}>{team}</Text>
                </View>
              )}
              {player && player.userId !== myUserId && !isBotSeatKey(player.userId) && (
                <PlayerMenu player={{ id: player.userId, username: player.username }} />
              )}
            </SeatRow>
          </React.Fragment>
        );
      })}
    </View>
  );
}

/** Keyed by its occupant, so a seat that changes hands enters again. */
function SeatRow({
  seatIndex,
  style,
  children,
}: {
  seatIndex: number;
  style: React.ComponentProps<typeof View>["style"];
  children: React.ReactNode;
}) {
  const entrance = useEntrance(seatIndex);
  return (
    <Animated.View testID={`room-seat-${seatIndex}`} style={[StyleSheet.flatten(style), entrance]}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  seatRow: {
    paddingHorizontal: Spacing.xs,
    flexDirection: "row",
    alignItems: "center",
  },
  slotInfo: { flex: 1, gap: Spacing.xxs },
  slotName: { ...Type.bodyStrong, fontSize: FontSize.md },
  hostBadge: { ...Type.caption, color: Colors.gold },
  hostBadgeCompact: { fontSize: FontSize.xxs },
  slotWaiting: { ...Type.body, flex: 1, color: Colors.textMuted },
  slotHeld: { ...Type.body, flex: 1, color: Colors.goldLight },
  teamChip: {
    minWidth: TEAM_CHIP,
    height: TEAM_CHIP,
    borderRadius: Radius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  teamBadge: { fontFamily: "Rajdhani_700Bold", fontSize: FontSize.sm },
});
