// The privacy policy and the terms, each served from its one copy under docs/ as a plain page.
// There is no markdown renderer in the tree, so the text is shown as written, escaped.
import { readFileSync } from "node:fs";
import type express from "express";
import type { Request, Response } from "express";
import { LEGAL_PAGES, type LegalPage } from "../../shared/legalPages.ts";
import { Colors } from "../../lib/tokens.ts";
import { escapeHtml } from "./escapeHtml.ts";

const SOURCES: Record<LegalPage, string> = { privacy: "PRIVACY.md", terms: "TERMS.md" };

const CSS = `
  :root { color-scheme: dark; }
  body { margin: 0; background: ${Colors.bg}; color: ${Colors.text}; }
  main { font: 16px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; white-space: pre-wrap;
    overflow-wrap: anywhere; max-width: 44rem; margin: 0 auto; padding: 1.5rem 1rem 3rem; }
`;

export function renderLegalPage(markdown: string): string {
  const title = /^# (.+)$/m.exec(markdown)?.[1] ?? "Murlan";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${CSS}</style>
</head>
<body><main>${escapeHtml(markdown)}</main></body>
</html>`;
}

/** Reads each document once, at boot: a deploy that left docs/ behind fails to start rather than serving nothing. */
export function registerLegalPages(app: express.Application, docs: URL): void {
  for (const page of Object.keys(LEGAL_PAGES) as LegalPage[]) {
    const html = renderLegalPage(readFileSync(new URL(SOURCES[page], docs), "utf8"));
    app.get(LEGAL_PAGES[page], (_req: Request, res: Response) => {
      res.set("Cache-Control", "no-cache").type("html").send(html);
    });
  }
}
