import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { MenuLayout } from "@/components/MenuLayout";
import { usePage } from "@/components/pageFrame";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTranslation } from "@/lib/i18n";

/**
 * Every state that draws no table: the menus' own header carries the way out,
 * since this screen is opened from a table and a spectator with no control has
 * only the rail's knob left, which is the table's rather than the replay's.
 */
export function ReplayShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { h } = usePage();
  return (
    <MenuLayout header={<ScreenHeader title={t("replay.title")} backLabel={t("replay.back")} />} open>
      <View style={[styles.said, { minHeight: h }]}>{children}</View>
    </MenuLayout>
  );
}

const styles = StyleSheet.create({ said: { justifyContent: "center" } });
