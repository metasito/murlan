import { useTranslation } from "@/lib/i18n";
import { NoticeText, TableNotice } from "../TableNotice";
import { vacatedName } from "../noticeWidth";
import { useCountdown, useSecondsLeft } from "../countdown";

/**
 * A pass leaves no trace on the table, so this line is the only thing that says a seat is out of the
 * current trick. It stands until somebody plays, which is when `passedSeats` (passes.ts)
 * stops returning that seat.
 */
export function PassedMark({ scale }: { scale: number }) {
  const { t } = useTranslation();
  return (
    <TableNotice kind="passed" tone="quiet" scale={scale}>
      <NoticeText whole>{t("gameShared.passedLabel")}</NoticeText>
    </TableNotice>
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
    <TableNotice kind="reconnecting" tone="quiet" scale={scale} room={room}>
      <NoticeText testID="seat-reconnect-chip">{t("gameTable.seatReconnecting", { seconds: left })}</NoticeText>
    </TableNotice>
  );
}

export function VacatedMark({ username, scale, room }: { username: string; scale: number; room?: number }) {
  const { t, locale } = useTranslation();
  const shown = room === undefined ? username : vacatedName(username, locale, scale, room);
  return (
    <TableNotice kind="vacated" tone="quiet" scale={scale} room={room}>
      <NoticeText testID="seat-vacated-chip">{t("game.seatLeft", { username: shown })}</NoticeText>
    </TableNotice>
  );
}
