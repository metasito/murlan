import React, { memo, useState } from "react";
import { A11yStatus } from "@/lib/a11y";
import { announceTable, type TableA11yStrings, type TableNews } from "@/components/tableA11y";

/** The table's live region: each state in the news since the last one. A leaf, so remembering the last state never renders the table twice. */
export const TableAnnouncer = memo(function TableAnnouncer({ news, strings, veiled }: { news: TableNews; strings: TableA11yStrings; veiled: boolean }) {
  const [said, setSaid] = useState(() => ({ news, ...announceTable(null, news, strings) }));
  if (said.news !== news) {
    const { text, since } = announceTable(said.news, news, strings, said.since);
    setSaid({ news, text: text || said.text, since });
  }
  return <A11yStatus testID="table-status" label={said.text} veiled={veiled} />;
});
