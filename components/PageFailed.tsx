import { MenuButton } from "@/components/MenuButton";
import { Stopped } from "@/components/PageState";
import { reloadFresh } from "@/lib/device/freshReload";
import { useTranslation } from "@/lib/i18n";

/** A page whose own download failed. */
export function PageFailed({ title, retryA11yLabel }: { title?: string; retryA11yLabel?: string }) {
  const { t } = useTranslation();
  // The whole page: after a deploy only a new one names a chunk the server still has.
  const again = () => void reloadFresh();
  return (
    <Stopped title={title ?? t("common.pageFailedTitle")} body={t("common.pageFailedBody")}>
      <MenuButton label={t("common.retry")} accessibilityLabel={retryA11yLabel} onPress={again} fullWidth={false} />
    </Stopped>
  );
}
