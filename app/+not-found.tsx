import { router, Stack } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "@/lib/i18n";
import { Spacing } from "@/lib/theme";
import { MenuLayout } from "@/components/MenuLayout";
import { MenuButton } from "@/components/MenuButton";
import { ScreenHeader } from "@/components/ScreenHeader";
import { EmptyBlock } from "@/components/StateBlock";

// This screen is itself the fallback for a broken route, so "back" is not a
// valid destination: replace, don't push.
const goHome = () => router.replace("/");

export default function NotFoundScreen() {
  const { t } = useTranslation();
  return (
    <>
      <Stack.Screen options={{ title: t("notFound.screenTitle") }} />
      <MenuLayout scrollable={false} centered={false}>
        <ScreenHeader onBack={goHome} />
        <View style={styles.body}>
          <EmptyBlock icon="compass-outline" title={t("notFound.screenTitle")} body={t("notFound.title")} />
          <MenuButton label={t("common.backToMenu")} onPress={goHome} fullWidth={false} />
        </View>
      </MenuLayout>
    </>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, alignItems: "center", justifyContent: "center", gap: Spacing.md },
});
