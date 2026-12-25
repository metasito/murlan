import { router, Stack } from "expo-router";
import { useTranslation } from "@/lib/i18n";
import { MenuButton } from "@/components/MenuButton";
import { PageShell } from "@/components/PageShell";
import { Stopped } from "@/components/StateBlock";

// This screen is itself the fallback for a broken route, so "back" is not a
// valid destination: replace, don't push.
const goHome = () => router.replace("/");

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
