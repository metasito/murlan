import { useTranslation } from "@/lib/i18n";
import { NoticeIcon } from "../noticeIcon";
import { NoticeText, TableNotice } from "../TableNotice";

export function EmptyHandLine({ scale }: { scale: number }) {
  const { t } = useTranslation();
  return (
    <TableNotice kind="emptyHand" tone="gold" scale={scale}>
      <NoticeIcon name="checkmark-circle" />
      <NoticeText>{t("gameShared.emptyHand")}</NoticeText>
    </TableNotice>
  );
}
