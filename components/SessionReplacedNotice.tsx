import React from "react";
import { TerminalNotice } from "@/components/TerminalNotice";
import { useTranslation, type ServerPayload } from "@/lib/i18n";
import { AppModal } from "./AppModal";

/**
 * The account was opened somewhere else and this connection was closed for it.
 * Covers whatever screen the player was on: a game table left behind here goes
 * on rendering a full hand and an enabled Gioca button while receiving
 * nothing, so the state has to be stated rather than implied.
 *
 * Rendered in the view tree rather than through `Alert`, which is a no-op in
 * react-native-web — and the web bundle is what Replit serves.
 */
export function SessionReplacedNotice({
  payload,
  onReconnect,
  onLeave,
}: {
  payload: ServerPayload;
  onReconnect: () => void;
  onLeave: () => void;
}) {
  const { t, translateServerPayload } = useTranslation();

  return (
    // Escape and the Android back gesture are answered and ignored: leaving is
    // a button, not a dismissal.
    <AppModal accessibilityLabel={t("sessionReplaced.title")} onRequestClose={() => {}}>
      <TerminalNotice
        icon="swap-horizontal-outline"
        title={t("sessionReplaced.title")}
        body={translateServerPayload(payload)}
        primary={{
          label: t("sessionReplaced.reconnect"),
          onPress: onReconnect,
          hint: t("sessionReplaced.reconnectA11yHint"),
        }}
        secondary={{ label: t("common.backToMenu"), onPress: onLeave }}
      />
    </AppModal>
  );
}
