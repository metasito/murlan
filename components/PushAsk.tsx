// One line on the Friends screen: a key that turns invites' notifications on, or, on an iPhone or
// iPad in the browser, what it takes to get them.
import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { MenuButton } from "@/components/MenuButton";
import type { PushOffer } from "@/lib/device/webPush";
import { useTranslation } from "@/lib/i18n";
import { FontSize, Menu, Spacing, Type } from "@/lib/theme";

export function PushAsk({ offer, onAllow }: { offer: NonNullable<PushOffer>; onAllow: () => void }) {
  const { t } = useTranslation();
  return (
    <View style={styles.row}>
      <Text style={styles.body}>{t(offer === "ask" ? "friends.pushAsk" : "friends.pushInstall")}</Text>
      {offer === "ask" && <MenuButton label={t("friends.pushAllow")} onPress={onAllow} variant="ghost" size="sm" fullWidth={false} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.xs },
  body: { ...Type.body, color: Menu.line, fontSize: FontSize.md, textAlign: "center", flexShrink: 1 },
});
