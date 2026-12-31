import { useState } from "react";
import { router } from "expo-router";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { useOnlineRoom } from "@/context/onlineGameHooks";
import { returnNavigation } from "@/context/onlineRouting";
import { useTranslation } from "@/lib/i18n";

/**
 * A seat stands in the way of the table the player asked for: one they are at is left on a yes, and
 * one only the server knew of is gone back to, or left once asked twice.
 */
export function SeatElsewhereDialog() {
  const { t } = useTranslation();
  const { room, hasGame, seatElsewhere, returnToSeat, leaveSeatElsewhere, dismissSeatElsewhere } = useOnlineRoom();
  const [leavingFor, setLeavingFor] = useState<typeof seatElsewhere>(null);

  let request: ConfirmRequest | null = null;
  if (seatElsewhere?.at === "elsewhere" && leavingFor !== seatElsewhere) {
    request = {
      title: t("onlineGame.seatElsewhereTitle"),
      body: t("onlineGame.seatElsewhereBody"),
      cancelLabel: t("common.cancel"),
      confirmLabel: t("home.returnToTable"),
      onConfirm: () => {
        returnToSeat();
        const back = returnNavigation({ roomId: room?.roomId ?? null, hasGame }, seatElsewhere.roomId);
        if (back) router.navigate(back);
      },
      alternative: { label: t("onlineGame.seatElsewhereLeave"), onPress: () => setLeavingFor(seatElsewhere) },
    };
  } else if (seatElsewhere) {
    const waiting = seatElsewhere.at === "room";
    request = {
      title: t(waiting ? "room.leaveConfirmTitle" : "onlineGame.quitConfirmTitle"),
      body: t(waiting ? "room.leaveConfirmBody" : "onlineGame.quitConfirmNoPoints"),
      cancelLabel: t("common.cancel"),
      confirmLabel: t(waiting ? "room.leaveConfirmConfirm" : "onlineGame.quitConfirmConfirm"),
      destructive: true,
      onConfirm: leaveSeatElsewhere,
    };
  }

  return (
    <ConfirmDialog
      request={request}
      onClose={() => {
        setLeavingFor(null);
        dismissSeatElsewhere();
      }}
    />
  );
}
