// The privacy policy and the terms, each served from its one copy under legal/ as a branded page, and the
// generated open-source notices beside them.
// A sibling `PRIVACY.it.md` / `PRIVACY.sq.md` is served to a reader of that language; until there is one, the
// page's head is in theirs round the text there is. The app names its language (`?lang=`); a browser, its own.
import { existsSync, readFileSync } from "node:fs";
import type express from "express";
import type { Request, Response } from "express";
import { LEGAL_PAGES, type LegalPage } from "../../shared/legalPages.ts";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, translate, type Locale } from "../../shared/i18n.ts";
import { Colors, Enamel, Font, Menu, Radius, RoomGround } from "../../lib/tokens.ts";
import { escapeHtml } from "./escapeHtml.ts";
import { markdownToHtml } from "./markdownHtml.ts";
import { THIRD_PARTY_NOTICES } from "./thirdPartyNotices.ts";

const SOURCES: Record<Exclude<LegalPage, "licences">, string> = { privacy: "PRIVACY", terms: "TERMS" };
const BRAND = "Murlan Royale";

const TITLES = { privacy: "legal.privacyPolicy", terms: "legal.terms", licences: "legal.licences" } as const satisfies Record<LegalPage, string>;

const FACES = [...new Set([Font.display, Font.title, Font.name, Font.text])]
  .map((face) => `@font-face { font-family: "${face}"; src: url("/fonts/${face}.woff2") format("woff2"); font-display: swap; }`)
  .join("\n  ");

const CSS = `
  ${FACES}
  :root { color-scheme: dark; }
  body { margin: 0; padding: 0 1rem; color: ${Menu.words}; background: ${RoomGround.online[1]} linear-gradient(160deg, ${RoomGround.online.join(", ")}) fixed; }
  header, main { box-sizing: border-box; max-width: 46rem; margin: 0 auto; }
  header { display: flex; align-items: center; gap: 14px; padding: 16px 0 12px; }
  .title { margin: 0; font: 1.75rem/1.15 "${Font.display}", system-ui, sans-serif; }
  a.back { flex: none; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; color: ${Enamel.slab.ink};
    background: linear-gradient(${Enamel.slab.lit}, ${Enamel.slab.foot}); box-shadow: inset 0 1px 0 ${Enamel.slab.lip}, 0 3px 0 ${Enamel.slab.side}; }
  main { font: 16px/1.6 "${Font.text}", system-ui, sans-serif; overflow-wrap: anywhere; margin-bottom: 2rem;
    padding: 0.5rem 1.25rem 1.5rem; background: ${Enamel.ground}; border-radius: ${Radius.lg}px; box-shadow: inset 0 1px 0 ${Enamel.slab.lip}, 0 3px 0 ${Enamel.slab.side}; }
  h1, h2, h3 { font-family: "${Font.title}", system-ui, sans-serif; line-height: 1.2; }
  h1 { font-size: 2rem; margin: 1.25rem 0 0.5rem; }
  h2 { font-size: 1.4rem; margin: 2rem 0 0.5rem; color: ${Colors.headingText}; }
  h3 { font-size: 1.15rem; margin: 1.5rem 0 0.25rem; }
  strong { font-family: "${Font.title}", system-ui, sans-serif; font-weight: normal; }
  a { color: ${Colors.accentTextBright}; }
  ul, ol { padding-left: 1.4rem; }
  li { margin: 0.25rem 0; }
  blockquote { margin: 1rem 0; padding: 0.25rem 1rem; border-left: 3px solid ${Colors.edge}; background: ${Colors.fill}; }
  code { font: inherit; }
  pre { font: inherit; font-size: 0.85rem; white-space: pre-wrap; }
  hr { border: 0; border-top: 1px solid ${Colors.edgeSoft}; margin: 2rem 0; }
  table { display: block; overflow-x: auto; border-collapse: collapse; margin: 1rem 0; }
  th, td { text-align: left; vertical-align: top; padding: 0.5rem 0.75rem; border-bottom: 1px solid ${Colors.edgeSoft}; }
  th { font-family: "${Font.name}", system-ui, sans-serif; color: ${Colors.headingText}; }
`;

/** A document names a sibling page in backticks, which the reader can follow. */
const SIBLING = new RegExp(`<code>(${Object.values(LEGAL_PAGES).join("|")})</code>`, "g");

const CHEVRON = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';

/** `locale` is the reader's, `written` the language of the document itself; `page` names it in the head. */
export function renderLegalPage(markdown: string, locale: Locale = DEFAULT_LOCALE, { page, written = locale }: { page?: LegalPage; written?: Locale } = {}): string {
  const branded = markdown.replace(/^# Murlan\b(?! Royale)/m, `# ${BRAND}`);
  const named = page && translate(locale, TITLES[page]);
  const title = named ? `${named} – ${BRAND}` : (/^# (.+)$/m.exec(branded)?.[1] ?? BRAND);
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${CSS}</style>
</head>
<body>
<header><a class="back" href="/" aria-label="${escapeHtml(translate(locale, "legal.backToApp"))}">${CHEVRON}</a><p class="title">${escapeHtml(named ?? BRAND)}</p></header>
<main${written === locale ? "" : ` lang="${written}"`}>
${markdownToHtml(branded).replace(SIBLING, (_, path: string) => `<a href="${path}">${path}</a>`)}
</main></body>
</html>`;
}

/** The language a browser asks for: what is answered in it says `Vary: Accept-Language`. */
export function acceptedLocale(req: Request): Locale {
  // The default is offered first: a missing or `*` Accept-Language accepts
  // everything, so list order is the tie-breaker and must name the default.
  const offered = [DEFAULT_LOCALE, ...SUPPORTED_LOCALES.filter((locale) => locale !== DEFAULT_LOCALE)];
  return (req.acceptsLanguages(offered) || DEFAULT_LOCALE) as Locale;
}

/** Reads each document once, at boot: a deploy that left docs/ behind fails to start rather than serving nothing. */
export function registerLegalPages(app: express.Application, docs: URL): void {
  const written = (page: LegalPage, locale: Locale): [Locale, string] => {
    if (page === "licences") return [DEFAULT_LOCALE, THIRD_PARTY_NOTICES];
    const source = (of: Locale) => new URL(`${SOURCES[page]}${of === DEFAULT_LOCALE ? "" : `.${of}`}.md`, docs);
    const of = locale === DEFAULT_LOCALE || existsSync(source(locale)) ? locale : DEFAULT_LOCALE;
    return [of, readFileSync(source(of), "utf8")];
  };
  for (const page of Object.keys(LEGAL_PAGES) as LegalPage[]) {
    const byLocale = new Map<Locale, string>(
      SUPPORTED_LOCALES.map((locale) => {
        const [of, markdown] = written(page, locale);
        return [locale, renderLegalPage(markdown, locale, { page, written: of })];
      })
    );
    app.get(LEGAL_PAGES[page], (req: Request, res: Response) => {
      const asked = SUPPORTED_LOCALES.find((locale) => locale === req.query.lang);
      const locale = asked ?? acceptedLocale(req);
      res.set({ "Cache-Control": "no-cache", Vary: "Accept-Language" }).type("html").send(byLocale.get(locale));
    });
  }
}
