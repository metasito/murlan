// The privacy policy and the terms, each served from its one copy under docs/ as a branded page.
// A sibling `PRIVACY.it.md` / `PRIVACY.sq.md` is served to a reader whose Accept-Language asks for it.
import { existsSync, readFileSync } from "node:fs";
import type express from "express";
import type { Request, Response } from "express";
import { LEGAL_PAGES, type LegalPage } from "../../shared/legalPages.ts";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, translate, type Locale } from "../../shared/i18n.ts";
import { Colors, Font } from "../../lib/tokens.ts";
import { escapeHtml } from "./escapeHtml.ts";
import { markdownToHtml } from "./markdownHtml.ts";

const SOURCES: Record<LegalPage, string> = { privacy: "PRIVACY", terms: "TERMS" };
const BRAND = "Murlan Royale";

const FACES = [Font.rajdhaniSemiBold, Font.rajdhaniBold, Font.inter, Font.interMedium, Font.interSemiBold]
  .map((face) => `@font-face { font-family: "${face}"; src: url("/fonts/${face}.woff2") format("woff2"); font-display: swap; }`)
  .join("\n  ");

const CSS = `
  ${FACES}
  :root { color-scheme: dark; }
  body { margin: 0; background: ${Colors.bg}; color: ${Colors.text}; }
  main { font: 16px/1.6 "${Font.inter}", system-ui, sans-serif; overflow-wrap: anywhere;
    max-width: 44rem; margin: 0 auto; padding: 1.5rem 1rem 3rem; }
  h1, h2, h3 { font-family: "${Font.rajdhaniBold}", system-ui, sans-serif; line-height: 1.2; }
  h1 { font-size: 2rem; margin: 1.25rem 0 0.5rem; }
  h2 { font-size: 1.4rem; margin: 2rem 0 0.5rem; color: ${Colors.gold}; }
  h3 { font-size: 1.15rem; margin: 1.5rem 0 0.25rem; }
  strong { font-family: "${Font.interSemiBold}", system-ui, sans-serif; font-weight: normal; }
  a { color: ${Colors.goldLight}; }
  a.back { display: inline-block; padding: 0.75rem 0; font-family: "${Font.interMedium}", system-ui, sans-serif; }
  ul, ol { padding-left: 1.4rem; }
  li { margin: 0.25rem 0; }
  blockquote { margin: 1rem 0; padding: 0.25rem 1rem; border-left: 3px solid ${Colors.goldBorder}; background: ${Colors.goldGhost}; }
  code { background: ${Colors.bgSurface}; padding: 0.1em 0.35em; border-radius: 4px; font-size: 0.9em; }
  hr { border: 0; border-top: 1px solid ${Colors.goldSoft}; margin: 2rem 0; }
  table { display: block; overflow-x: auto; border-collapse: collapse; margin: 1rem 0; }
  th, td { text-align: left; vertical-align: top; padding: 0.5rem 0.75rem; border-bottom: 1px solid ${Colors.goldSoft}; }
  th { font-family: "${Font.rajdhaniSemiBold}", system-ui, sans-serif; color: ${Colors.gold}; }
`;

export function renderLegalPage(markdown: string, locale: Locale = DEFAULT_LOCALE): string {
  const branded = markdown.replace(/^# Murlan\b(?! Royale)/m, `# ${BRAND}`);
  const title = /^# (.+)$/m.exec(branded)?.[1] ?? BRAND;
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${CSS}</style>
</head>
<body><main>
<a class="back" href="/">&larr; ${escapeHtml(translate(locale, "legal.backToApp"))}</a>
${markdownToHtml(branded)}
</main></body>
</html>`;
}

/** Reads each document once, at boot: a deploy that left docs/ behind fails to start rather than serving nothing. */
export function registerLegalPages(app: express.Application, docs: URL): void {
  for (const page of Object.keys(LEGAL_PAGES) as LegalPage[]) {
    const byLocale = new Map<Locale, string>();
    for (const locale of SUPPORTED_LOCALES) {
      const file = new URL(`${SOURCES[page]}${locale === DEFAULT_LOCALE ? "" : `.${locale}`}.md`, docs);
      if (locale === DEFAULT_LOCALE || existsSync(file)) byLocale.set(locale, renderLegalPage(readFileSync(file, "utf8"), locale));
    }
    const offered = [...byLocale.keys()];
    app.get(LEGAL_PAGES[page], (req: Request, res: Response) => {
      const locale = (req.acceptsLanguages(offered) || DEFAULT_LOCALE) as Locale;
      res.set({ "Cache-Control": "no-cache", Vary: "Accept-Language" }).type("html").send(byLocale.get(locale));
    });
  }
}
