import { useState } from "react";
import { router } from "expo-router";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { useOnlineRoom } from "@/context/onlineGameHooks";
import { returnNavigation } from "@/context/onlineRouting";
import { useTranslation } from "@/lib/i18n";

/** The server refused a new seat because the account still holds one in a running match: back to it, or out of it for good. */
export function SeatElsewhereDialog() {
  const { t } = useTranslation();
  const { room, hasGame, seatElsewhere, returnToSeat, leaveSeatElsewhere, dismissSeatElsewhere } = useOnlineRoom();
  const [leavingFor, setLeavingFor] = useState<string | null>(null);

  const leaving = seatElsewhere !== null && leavingFor === seatElsewhere;
  const request: ConfirmRequest | null =
    seatElsewhere === null
      ? null
      : leaving
        ? {
            title: t("onlineGame.quitConfirmTitle"),
            body: t("onlineGame.quitConfirmBody"),
            cancelLabel: t("common.cancel"),
            confirmLabel: t("onlineGame.quitConfirmConfirm"),
            destructive: true,
            onConfirm: leaveSeatElsewhere,
          }
        : {
            title: t("onlineGame.seatElsewhereTitle"),
            body: t("onlineGame.seatElsewhereBody"),
            cancelLabel: t("common.cancel"),
            confirmLabel: t("home.returnToTable"),
            onConfirm: () => {
              returnToSeat();
              const back = returnNavigation({ roomId: room?.roomId ?? null, hasGame }, seatElsewhere);
              if (back) router.navigate(back);
            },
            alternative: { label: t("onlineGame.seatElsewhereLeave"), onPress: () => setLeavingFor(seatElsewhere) },
          };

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
