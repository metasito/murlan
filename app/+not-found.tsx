import { router, Stack } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "@/lib/i18n";
import { Spacing, Type } from "@/lib/theme";
import { MenuLayout } from "@/components/MenuLayout";
import { usePage } from "@/components/pageFrame";
import { JESTER } from "@/components/parts/figureModel";
import { frameWidth } from "@/components/parts/Frame";
import { Portrait } from "@/components/parts/Portrait";
import { MenuButton } from "@/components/MenuButton";
import { ScreenHeader } from "@/components/ScreenHeader";

// This screen is itself the fallback for a broken route, so "back" is not a
// valid destination: replace, don't push.
const WORDS_W = 360;

const goHome = () => router.replace("/");

export default function NotFoundScreen() {
  const { t } = useTranslation();
  const page = usePage();
  return (
    <>
      <Stack.Screen options={{ title: t("notFound.screenTitle") }} />
      <MenuLayout
        header={<ScreenHeader title={t("notFound.screenTitle")} onBack={goHome} />}
        open
        centered
      >
        <View style={[styles.body, page.lying && styles.beside]}>
          <Portrait name={JESTER} mood="sour" w={frameWidth(page, page.lying ? 0 : page.h / 2)} />
          <View style={[styles.told, page.lying && styles.start]}>
            <Text style={[styles.words, page.lying && styles.wordsBeside]}>{t("notFound.title")}</Text>
            <MenuButton label={t("common.backToMenu")} onPress={goHome} fullWidth={false} />
          </View>
        </View>
      </MenuLayout>
    </>
  );
}

const styles = StyleSheet.create({
  words: { ...Type.heading, textAlign: "center" },
  wordsBeside: { textAlign: "left" },
  body: { alignItems: "center", justifyContent: "center", gap: Spacing.lg },
  beside: { flexDirection: "row", gap: Spacing.xl },
  told: { alignItems: "center", gap: Spacing.lg, flexShrink: 1, maxWidth: WORDS_W },
  start: { alignItems: "flex-start" },
});
