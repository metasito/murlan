import { router, Stack } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "@/lib/i18n";
import { Spacing, Type } from "@/lib/theme";
import { MenuLayout } from "@/components/MenuLayout";
import { useAside } from "@/components/pageFrame";
import { FRAME_TALL } from "@/components/parts/Frame";
import { JESTER } from "@/components/parts/figureModel";
import { Portrait } from "@/components/parts/Portrait";
import { MenuButton } from "@/components/MenuButton";
import { ScreenHeader } from "@/components/ScreenHeader";

// This screen is itself the fallback for a broken route, so "back" is not a
// valid destination: replace, don't push.
const goHome = () => router.replace("/");

export default function NotFoundScreen() {
  const { t } = useTranslation();
  const { lying, h } = useAside();
  return (
    <>
      <Stack.Screen options={{ title: t("notFound.screenTitle") }} />
      <MenuLayout
        header={<ScreenHeader onBack={goHome} />}
        aside={lying ? <View style={styles.face}><Portrait name={JESTER} w={Math.min(FACE_W, h / FRAME_TALL)} /></View> : undefined}
      >
        <View style={styles.body}>
          <Text style={styles.title} accessibilityRole="header">{t("notFound.screenTitle")}</Text>
          <Text style={styles.words}>{t("notFound.title")}</Text>
          <MenuButton label={t("common.backToMenu")} onPress={goHome} fullWidth={false} />
        </View>
      </MenuLayout>
    </>
  );
}

const FACE_W = 184;

const styles = StyleSheet.create({
  face: { alignItems: "center", paddingTop: Spacing.sm },
  title: Type.heading,
  words: { ...Type.body, textAlign: "center" },
  body: { alignItems: "center", gap: Spacing.md, paddingVertical: Spacing.lg },
});
