import React, { useState } from "react";
import { Platform } from "react-native";
import { router, useSegments } from "expo-router";
import { AppModal } from "@/components/AppModal";
import { TerminalNotice } from "@/components/TerminalNotice";
import { getUpdate } from "@/lib/device/getUpdate";
import { useTranslation } from "@/lib/i18n";
import { stayOffline, useUpdateRequired } from "@/lib/updateRequired";

/** Said wherever the player is, and once they chose to stay offline, on the online screens alone. */
export function UpdateRequired() {
  const update = useUpdateRequired();
  const [screen] = useSegments();
  const [getting, setGetting] = useState(false);
  const { t } = useTranslation();
  const needsServer = screen === "(online)";
  const get = () => {
    setGetting(true);
    void getUpdate().catch(() => {}).finally(() => setGetting(false));
  };
  const playOffline = () => {
    stayOffline();
    // A game against the bots under this notice goes on.
    if (screen !== "game") router.replace({ pathname: "/lobby", params: { mode: "bot" } });
  };
  return (
    <AppModal
      visible={update === "required" || (update === "offline" && needsServer)}
      onRequestClose={() => {}}
      accessibilityLabel={t("updateRequired.title")}
    >
      <TerminalNotice
        mood="glad"
        title={t("updateRequired.title")}
        body={t(Platform.OS === "web" ? "updateRequired.body" : "updateRequired.bodyNative")}
        primary={{ label: t(Platform.OS === "web" ? "updateRequired.reload" : "updateRequired.get"), onPress: get, loading: getting }}
        secondary={{ label: t("lobby.titleVsBot"), onPress: playOffline, disabled: getting }}
      />
    </AppModal>
  );
}
