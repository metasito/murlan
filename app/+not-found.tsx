import { Stack } from "expo-router";
import { goHome } from "@/lib/goHome";
import { useTranslation } from "@/lib/i18n";
import { MenuButton } from "@/components/MenuButton";
import { PageShell } from "@/components/PageShell";
import { Stopped } from "@/components/PageState";

export default function NotFoundScreen() {
  const { t } = useTranslation();
  return (
    <>
      <Stack.Screen options={{ title: t("notFound.screenTitle") }} />
      <PageShell title={t("notFound.screenTitle")} onBack={goHome}>
        <Stopped title={t("notFound.title")}>
          <MenuButton label={t("common.backToMenu")} onPress={goHome} fullWidth={false} />
        </Stopped>
      </PageShell>
    </>
  );
}
