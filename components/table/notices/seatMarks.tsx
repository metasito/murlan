import { StyleSheet, View } from "react-native";
import { useTranslation } from "@/lib/i18n";
import { NoticeText, TableNotice } from "../TableNotice";
import { markAt, mockupPx } from "../noticeModel";
import { vacatedName } from "../noticeWidth";
import { useCountdown, useSecondsLeft } from "../countdown";

/** Any width past the widest mark: the slot only centres it. */
const MARK_SLOT = 120;

/**
 * A pass leaves no trace on the felt, so this mark is the only thing that says a seat is out of the
 * current trick. It stands until somebody plays, which is when `passedSeats` (passes.ts)
 * stops returning that seat. `disc` is the box it is placed against.
 */
export function PassedMark({ side, disc, scale }: { side: "top" | "side"; disc: number; scale: number }) {
  const { t } = useTranslation();
  const at = markAt(side, scale);
  const slot = mockupPx(MARK_SLOT, scale);
  return (
    <View pointerEvents="none" style={[styles.slot, { width: slot, left: disc / 2 + at.x - slot / 2, top: disc / 2 + at.y }]}>
      <TableNotice kind="passed" tone="neutral" scale={scale}>
        <NoticeText>{t("gameShared.passedLabel")}</NoticeText>
      </TableNotice>
    </View>
  );
}

/**
 * A seat's own disconnect countdown, for the whole grace (docs/GAME-RULES.md § Decisions). Ticks
 * locally off the server's own `seconds`, restarted by `resetKey`.
 */
export function ReconnectingMark({ seconds, resetKey, scale, room }: { seconds: number; resetKey: string; scale: number; room?: number }) {
  const { t } = useTranslation();
  const left = useSecondsLeft(useCountdown({ seconds, resetKey, running: true }));

  return (
    <TableNotice kind="reconnecting" tone="neutral" scale={scale} room={room}>
      <NoticeText testID="seat-reconnect-chip">{t("gameTable.seatReconnecting", { seconds: left })}</NoticeText>
    </TableNotice>
  );
}

export function VacatedMark({ username, scale, room }: { username: string; scale: number; room?: number }) {
  const { t, locale } = useTranslation();
  const shown = room === undefined ? username : vacatedName(username, locale, scale, room);
  return (
    <TableNotice kind="vacated" tone="neutral" scale={scale} room={room}>
      <NoticeText testID="seat-vacated-chip">{t("game.seatLeft", { username: shown })}</NoticeText>
    </TableNotice>
  );
}

const styles = StyleSheet.create({
  slot: { position: "absolute", alignItems: "center" },
});
