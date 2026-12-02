import React from "react";
import { Linking } from "react-native";
import { reloadAppAsync } from "expo";
import { AppModal } from "@/components/AppModal";
import { TerminalNotice } from "@/components/TerminalNotice";
import { useTranslation } from "@/lib/i18n";
import { storeListingUrl } from "@/lib/storeListing";
import { useUpdateRequired } from "@/lib/updateRequired";

export function UpdateRequired() {
  const required = useUpdateRequired();
  const { t } = useTranslation();
  if (!required) return null;
  const store = storeListingUrl();
  return (
    <AppModal onRequestClose={() => {}} accessibilityLabel={t("updateRequired.title")}>
      <TerminalNotice
        icon="download-outline"
        title={t("updateRequired.title")}
        body={store ? t("updateRequired.bodyStore") : t("updateRequired.body")}
        primary={{
          label: store ? t("updateRequired.store") : t("updateRequired.reload"),
          onPress: () => void (store ? Linking.openURL(store) : reloadAppAsync()).catch(() => {}),
        }}
      />
    </AppModal>
  );
}
