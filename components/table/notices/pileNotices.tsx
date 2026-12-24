import { NoticeText, TableNotice } from "../TableNotice";
import { NoticeIcon } from "../noticeIcon";

/** The seat that took the trick, under the pile where the exchange's note stands. */
export function TrickWinnerMark({ name, scale }: { name: string; scale: number }) {
  return (
    <TableNotice kind="trickWinner" tone="lit" scale={scale}>
      <NoticeIcon name="star" />
      <NoticeText>{name}</NoticeText>
    </TableNotice>
  );
}
