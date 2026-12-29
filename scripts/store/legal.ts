// Whether the site's translated legal pages still translate the English documents as they stand.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const LEGAL_SOURCES = { privacy: "PRIVACY.md", terms: "TERMS.md" } as const;
const TRANSLATED = ["it", "sq"];
const DIGITS = 12;

/** A translation's first line names the digest of the English text it was made from. */
export function staleTranslations(root: string): string[] {
  const found: string[] = [];
  for (const [page, source] of Object.entries(LEGAL_SOURCES)) {
    const now = createHash("sha256").update(readFileSync(path.join(root, "docs", source))).digest("hex").slice(0, DIGITS);
    for (const lang of TRANSLATED) {
      const file = `docs/app-store/site/${lang}/${page}.md`;
      const first = existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), "utf8").split("\n", 1)[0] : "";
      if (!first.includes(` at ${now} `)) found.push(`${file} does not translate docs/${source} as it stands: update it and write "at ${now}" in its first line`);
    }
  }
  return found;
}
