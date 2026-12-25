import React from "react";
import { StyleSheet, View } from "react-native";
import { Figure } from "@/components/parts/Figure";
import type { Figure as FigureOf } from "@/components/parts/figureModel";
import { keyScale, seatNameSet } from "@/components/seatLayout";
import type { Rect } from "@/components/tableLayout";
import { SeatCount } from "@/components/table/seats";
import { MedalFace } from "@/components/table/medal";
import { TableText } from "@/components/table/TableText";
import { NOTICE_FACES } from "@/components/table/noticeModel";
import type { Player } from "@/lib/game/gameEngine";
import { Spacing, TableLook } from "@/lib/theme";

const FACE = 40;
const GAP = 6;
const MEDAL = 24;

/** The seat a table is watched from: who sits there and how many cards they hold, where a player has PASSA. */
export function WatchedSeat({ player, cards, seats, look, box, room, scale }: { player: Player; cards: number; /** How many sit at the table: its last place wins no medal. */ seats: number; look: FigureOf; box: object; room: Rect; scale: number }) {
  const u = keyScale(scale);
  const set = seatNameSet(scale);
  return (
    <View testID="watched-seat" pointerEvents="none" style={[styles.seat, box, { width: room.w, height: room.h, gap: GAP * u }]}>
      <Figure name={player.name} look={look} size={FACE * u} />
      <View style={styles.line}>
        <TableText numberOfLines={1} style={[styles.name, NOTICE_FACES[set.face], { fontSize: set.size }]}>{player.name}</TableText>
        {cards === 0 && player.finishPosition !== undefined && (
          <View style={styles.medal}>
            <MedalFace testID="watched-medal" place={player.finishPosition} seats={seats} size={MEDAL * u} />
          </View>
        )}
        {cards > 0 && <SeatCount cards={cards} last={cards === 1} scale={scale} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  seat: { position: "absolute", alignItems: "center", justifyContent: "flex-end" },
  line: { flexDirection: "row", alignItems: "center", maxWidth: "100%" },
  medal: { marginLeft: Spacing.xs },
  name: { color: TableLook.ivory, flexShrink: 1 },
});
