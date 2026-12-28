import React from "react";
import { Platform } from "react-native";
import { reloadAppAsync } from "expo";
import { AppModal } from "@/components/AppModal";
import { TerminalNotice } from "@/components/TerminalNotice";
import { dropServiceWorker } from "@/lib/device/serviceWorker";
import { useTranslation } from "@/lib/i18n";
import { openStore, updateAction } from "@/lib/storeListing";
import { useUpdateRequired } from "@/lib/updateRequired";

export function UpdateRequired() {
  const required = useUpdateRequired();
  const { t } = useTranslation();
  if (!required) return null;
  const action = updateAction();
  const body =
    action === "reload" ? "updateRequired.body" : Platform.OS === "ios" ? "updateRequired.bodyIos" : "updateRequired.bodyStore";
  const primary =
    action === "reload"
      ? { label: t("updateRequired.reload"), onPress: () => void dropServiceWorker().then(() => reloadAppAsync()).catch(() => {}) }
      : action === "store"
        ? { label: t("updateRequired.store"), onPress: () => void openStore().catch(() => {}) }
        : undefined;
  return (
    <AppModal onRequestClose={() => {}} accessibilityLabel={t("updateRequired.title")}>
      <TerminalNotice mood="glad" title={t("updateRequired.title")} body={t(body)} primary={primary} />
    </AppModal>
  );
}
