import { useNotification } from "@/context/NotificationContext";
import { openLegalPage } from "@/lib/legalLinks";
import { useTranslation } from "@/lib/i18n";
import type { LegalPage } from "@/shared/legalPages";

export function useOpenLegalPage(): (page: LegalPage) => Promise<void> {
  const { t, locale } = useTranslation();
  const { notifyError } = useNotification();
  return async (page) => {
    if (!(await openLegalPage(page, locale))) notifyError(t("legal.openFailedBody"), { title: t("legal.openFailedTitle") });
  };
}
