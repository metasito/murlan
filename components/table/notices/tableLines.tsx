import { useTranslation } from "@/lib/i18n";
import { NoticeGlyph, NoticeText, TableNotice } from "../TableNotice";

export function EmptyHandLine({ scale }: { scale: number }) {
  const { t } = useTranslation();
  return (
    <TableNotice kind="emptyHand" tone="gold" scale={scale}>
      <NoticeGlyph name="checkmark-circle" step="s" />
      <NoticeText>{t("gameShared.emptyHand")}</NoticeText>
    </TableNotice>
  );
}
