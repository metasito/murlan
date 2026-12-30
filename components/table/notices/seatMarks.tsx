import { StyleSheet, View } from "react-native";
import { a11yGroup } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { NoticeText, TableNotice } from "../TableNotice";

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

/** The line of the seat's player has dropped: the ring round them says how long they have to come back. */
export function AwayMark({ scale }: { scale: number }) {
  const { t } = useTranslation();
  return (
    <TableNotice kind="away" tone="quiet" scale={scale}>
      <NoticeText whole>{t("seat.offline")}</NoticeText>
    </TableNotice>
  );
}

/** What a seat's figure shows without a word, for a reader: its player is on the way back, or a bot plays for them. */
export function SeatAwaySpoken({ username, returning }: { username: string; returning: boolean }) {
  const { t } = useTranslation();
  return (
    <View
      testID={returning ? "seat-reconnect-chip" : "seat-vacated-chip"}
      pointerEvents="none"
      {...a11yGroup(returning ? t("gameTable.seatReconnecting", { username }) : t("server.PLAYER_LEFT_BOT_TAKEOVER", { username }))}
      style={StyleSheet.absoluteFill}
    />
  );
}
