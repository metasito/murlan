import type { ReactNode } from "react";
import { MenuLayout } from "@/components/MenuLayout";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTranslation } from "@/lib/i18n";

/**
 * Every state that draws no table: the menus' own header carries the way out,
 * since this screen is opened from a table and a spectator with no control has
 * only the rail's knob left, which is the table's rather than the replay's.
 */
export function ReplayShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <MenuLayout header={<ScreenHeader title={t("replay.title")} backLabel={t("replay.back")} />}>
      {children}
    </MenuLayout>
  );
}
