import { useNotification } from "@/context/NotificationContext";
import { openLegalPage } from "@/lib/legalLinks";
import { useTranslation } from "@/lib/i18n";
import type { LegalPage } from "@/shared/legalPages";

export function useOpenLegalPage(): (page: LegalPage) => Promise<void> {
  const { t } = useTranslation();
  const { notifyError } = useNotification();
  return async (page) => {
    if (!(await openLegalPage(page))) notifyError(t("legal.openFailedBody"), { title: t("legal.openFailedTitle") });
  };
}
