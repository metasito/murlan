/**
 * The public site App Store Connect links to, as static files: `npm run store:site -- <folder>`.
 *
 * Every word comes from this repository: the legal pages from legal/PRIVACY.md and legal/TERMS.md, the rest from
 * the store pictures' captions and website/. The folder is the site's own repository, so nothing is
 * edited there. No script, no cookie, nothing fetched from elsewhere, and every link a reader can press relative; only
 * what a search engine or a shared link reads names the site's address.
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { Colors, Enamel, Font, Menu, RoomGround } from "../../lib/tokens.ts";
import { escapeHtml } from "../../server/http/escapeHtml.ts";
import { markdownToHtml } from "../../server/http/markdownHtml.ts";
import { THIRD_PARTY_NOTICES } from "../../server/http/thirdPartyNotices.ts";
import { loadCatalog, translate, type Locale } from "../../shared/i18n.ts";
import { SHARE } from "./designs.ts";
import { framed, type Words } from "./frame.ts";
import { SITE_MARK, siteFolderProblem } from "./kit.ts";
import { LEGAL_SOURCES, staleTranslations } from "./legal.ts";
import { HOME_ART, HOME_CSS, homeOf, LOGO, servedArt } from "./siteHome.ts";
import { webpOf } from "./webp.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const KIT = path.join(ROOT, "store");
const BRAND = "Murlan Royale";
const EMAIL = "support@murlanroyale.com";
const ICON_W = 180;

const LANGS: Record<Locale, { named: string; at: string; texts: string; shots: string; region: string }> = {
  en: { named: "English", at: "", texts: "metadata/en-US", shots: "en-US", region: "en_US" },
  it: { named: "Italiano", at: "it/", texts: "metadata/it", shots: "it", region: "it_IT" },
  sq: { named: "Shqip", at: "sq/", texts: "sq", shots: "sq", region: "sq_AL" },
};
const WORDS: Record<Locale, { support: string; languages: string; hosted: string; who: string; translated: string }> = {
  en: {
    support: "Support",
    languages: "Language",
    who: "Murlan Royale is made by Ylber Meta, Switzerland.",
    hosted: "This site sets no cookies and runs no scripts. GitHub hosts it and receives its visitors' IP addresses",
    translated: "",
  },
  it: {
    support: "Assistenza",
    languages: "Lingua",
    who: "Murlan Royale è fatto da Ylber Meta, Svizzera.",
    hosted: "Questo sito non usa cookie né script. Lo ospita GitHub, che riceve gli indirizzi IP di chi lo visita",
    translated: "Traduzione del testo inglese, che fa fede.",
  },
  sq: {
    support: "Ndihmë",
    languages: "Gjuha",
    who: "Murlan Royale është bërë nga Ylber Meta, Zvicër.",
    hosted: "Kjo faqe nuk vendos cookie dhe nuk ka skripte. E mban GitHub, i cili merr adresat IP të vizitorëve",
    translated: "Përkthim i tekstit anglisht, që është ai i vlefshëm.",
  },
};
const HOSTED_POLICY = "https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement";

const FACES = [...new Set([Font.display, Font.title, Font.name, Font.text])];
const CSS = `${FACES.map((face) => `@font-face { font-family: "${face}"; src: url("fonts/${face}.woff2") format("woff2"); font-display: swap; }`).join("\n")}
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; padding: 0 16px; color: ${Menu.words}; background: ${RoomGround.online[1]} linear-gradient(160deg, ${RoomGround.online.join(", ")}) fixed; font: 17px/1.6 "${Font.text}", system-ui, sans-serif; }
header, main, footer { max-width: 60rem; margin: 0 auto; }
::selection { color: ${Colors.actionInk}; background: ${Colors.action}; }
header { display: flex; align-items: center; gap: 4px 20px; padding: 14px 0; }
.brand { display: flex; align-items: center; gap: 12px; margin-right: auto; font: 1.35rem/1.1 "${Font.display}", system-ui, sans-serif; text-decoration: none; }
.brand img { width: 44px; height: 44px; border-radius: 11px; }
nav { display: flex; flex-wrap: wrap; gap: 0 16px; }
nav a { display: inline-flex; align-items: center; min-height: 44px; text-decoration: none; }
a { color: ${Colors.accentTextBright}; }
.brand, nav a { color: ${Menu.words}; }
nav a:hover { text-decoration: underline; text-underline-offset: 6px; }
nav a[aria-current] { color: ${Colors.accentTextBright}; }
a:focus-visible { outline: 3px solid ${Colors.accentTextBright}; outline-offset: 3px; border-radius: 4px; }
h1, h2, h3 { font-family: "${Font.title}", system-ui, sans-serif; line-height: 1.2; font-weight: normal; text-wrap: balance; }
strong { font-family: "${Font.name}", system-ui, sans-serif; font-weight: normal; }
.slab > * { max-width: 68ch; }
h1 { font: clamp(2rem, 1.4rem + 2.4vw, 3rem)/1.1 "${Font.display}", system-ui, sans-serif; margin: 0.6rem 0; }
h2 { font-size: 1.4rem; margin: 2rem 0 0.4rem; }
.slab { padding: clamp(12px, 3vw, 36px) clamp(20px, 5vw, 56px) clamp(24px, 4vw, 48px); margin-bottom: 24px; border-radius: 18px; background: ${Enamel.ground}; box-shadow: inset 0 1px 0 ${Enamel.slab.lip}, 0 4px 0 ${Enamel.slab.side}; overflow-wrap: break-word; }
img { max-width: 100%; height: auto; }
ul { padding-left: 1.3rem; }
li { margin: 0.3rem 0; }
blockquote { margin: 1rem 0; padding: 0.25rem 1rem; border-radius: 10px; background: ${Colors.fill}; }
code { font: inherit; }
pre { font: inherit; font-size: 0.85rem; white-space: pre-wrap; }
table { display: block; overflow-x: auto; border-collapse: collapse; }
th, td { min-width: 10rem; text-align: left; vertical-align: top; padding: 0.5rem 0.75rem 0.5rem 0; border-bottom: 1px solid ${Colors.edgeSoft}; }
footer { padding: 0 0 32px; font-size: 0.95rem; }
footer p { margin: 0.4rem 0; }
footer a { color: ${Menu.words}; }
@media (max-width: 480px) { .brand span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; } header > nav { gap: 0 13px; } }
@media (max-width: 360px) { header { gap: 14px; font-size: 0.88rem; } header > nav { gap: 0 9px; } }
${HOME_CSS}`;

const INNER = ["support/", "privacy/", "terms/", "delete-account/"] as const;
type Page = "" | (typeof INNER)[number];
const PAGES: readonly Page[] = ["", ...INNER];

const read = (...at: string[]) => readFileSync(path.join(...at), "utf8").trim();
/** Where the site is published, for what must name it in full: https://ogp.me takes no relative address. */
const BASE = read(KIT, "metadata/en-US/marketing_url.txt");
const titleOf = (page: Page, lang: Locale) =>
  page === "support/" ? WORDS[lang].support : page === "" ? BRAND : translate(lang, page === "privacy/" ? "legal.privacyPolicy" : page === "terms/" ? "legal.terms" : "settings.deleteAccount");

function shell({ lang, page, title, body, up, licences = false }: { lang: Locale; page: Page; title: string; body: string; up: string; licences?: boolean }): string {
  const { at } = LANGS[lang];
  const link = (to: Page) => `${up}${at}${to}` || "./";
  const here = (on: boolean) => (on && !licences ? ' aria-current="page"' : "");
  const home = page === "" && !licences;
  const slogan = read(KIT, LANGS[lang].texts, "subtitle.txt");
  const named = home ? `${BRAND} – ${slogan}` : `${title} – ${BRAND}`;
  const about = home ? read(KIT, LANGS[lang].texts, "promotional_text.txt") : slogan;
  const address = `${BASE}${licences ? "licences/" : `${at}${page}`}`;
  const w = WORDS[lang];
  const short: Record<Exclude<Page, "">, string> = { "support/": w.support, "privacy/": translate(lang, "legal.privacyShort"), "terms/": translate(lang, "legal.termsShort"), "delete-account/": translate(lang, "settings.deleteAccount") };
  const linkTo = (to: Exclude<Page, "">) => `<a href="${link(to)}"${here(to === page)}>${escapeHtml(short[to])}</a>`;
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(named)}</title>
<meta name="description" content="${escapeHtml(about)}">
<meta name="theme-color" content="${RoomGround.online[1]}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${BRAND}">
<meta property="og:title" content="${escapeHtml(named)}">
<meta property="og:description" content="${escapeHtml(about)}">
<meta property="og:url" content="${address}">
<meta property="og:locale" content="${LANGS[lang].region}">
<meta property="og:image" content="${BASE}share/${lang}.jpg">
<meta property="og:image:width" content="${SHARE.stage.w}">
<meta property="og:image:height" content="${SHARE.stage.h}">
<meta property="og:image:alt" content="${escapeHtml(`${BRAND}: ${slogan}`)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${address}">
${licences ? "" : (Object.keys(LANGS) as Locale[]).map((l) => `<link rel="alternate" hreflang="${l}" href="${BASE}${LANGS[l].at}${page}">\n`).join("")}<link rel="icon" href="${up}icon.webp">
<link rel="apple-touch-icon" href="${up}apple-touch-icon.png">
<link rel="stylesheet" href="${up}site.css">
</head>
<body${home ? ' class="home"' : ""}>
<header>
<a class="brand" href="${link("")}"><img src="${up}icon.webp" alt="" width="44" height="44"><span>${BRAND}</span></a>
<nav>
${linkTo("support/")}
</nav>
<nav aria-label="${w.languages}">
${(Object.keys(LANGS) as Locale[]).map((l) => `<a href="${`${up}${LANGS[l].at}${page}` || "./"}" lang="${l}" hreflang="${l}"${here(l === lang)}>${LANGS[l].named}</a>`).join("\n")}
</nav>
</header>
<main>
${body}
</main>
<footer>
<nav aria-label="${BRAND}">
${INNER.map(linkTo).join("\n")}
</nav>
<p>${w.who} <a href="mailto:${EMAIL}">${EMAIL}</a></p>
<p>${w.hosted} (<a href="${HOSTED_POLICY}">GitHub</a>).</p>
</footer>
</body>
</html>
`;
}

/** A link to a document's file, as the repository reads it, becomes the server's path to it. */
const served = (markdown: string) => markdown.replace(/\]\((?:[./]*|(?:\.\.\/)+legal\/)(privacy|terms|delete-account)\.md\)/gi, (_, to: string) => `](/${to.toLowerCase()})`);

/** The legal documents name their siblings by the server's paths; here each is a folder beside this one. */
const linked = (html: string, up: string, at: string) =>
  html
    .replace(/<code>\/(privacy|terms|licences)<\/code>/g, '<a href="/$1">/$1</a>')
    .replace(/href="\/(privacy|terms|licences|delete-account)"/g, (_, to: string) => `href="${up}${to === "licences" ? "" : at}${to}/"`);

const slab = (html: string) => `<div class="slab">\n${html}\n</div>`;

function bodyOf(page: Exclude<Page, "">, lang: Locale, up: string): string {
  const { at } = LANGS[lang];
  const name = page.slice(0, -1);
  if (page === "support/" || page === "delete-account/") return slab(linked(markdownToHtml(served(read(ROOT, "website", lang, `${name}.md`))), up, at));
  const source = LEGAL_SOURCES[name as keyof typeof LEGAL_SOURCES];
  const markdown = lang === "en" ? read(ROOT, "legal", source) : read(ROOT, "website", lang, `${name}.md`).replace(/^<!--.*-->\s*/, "");
  const note = WORDS[lang].translated && `<p>${WORDS[lang].translated} <a href="${up}${page}" lang="en" hreflang="en">English</a></p>\n`;
  return slab(note + linked(markdownToHtml(markdown.replace(/^# Murlan\b/m, `# ${BRAND}`)), up, at));
}

const [target] = process.argv.slice(2);
if (!target) throw new Error("name the site's folder: npm run store:site -- ../murlan-royale-site");
const out = path.resolve(target);
const refused = siteFolderProblem(ROOT, out);
if (refused) throw new Error(refused);
const stale = staleTranslations(ROOT);
if (stale.length > 0) throw new Error(stale.join("\n"));

/** An earlier edition's pictures, which this one does not overwrite. */
for (const old of ["shots", "icon.png"]) rmSync(path.join(out, old), { recursive: true, force: true });

const write = (file: string, text: string | Buffer) => {
  if (file.endsWith(".html") && /href="[^"]*\.md"/.test(String(text))) throw new Error(`${file} links to a repository file, which the site does not have`);
  mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
  writeFileSync(path.join(out, file), text);
};
// First: it marks the folder as the site, so a build that fails can be run again.
write("README.md", `${SITE_MARK}

The pages App Store Connect links to. Everything here is generated by \`npm run store:site\` in
[metasito/murlan](https://github.com/metasito/murlan); change the text there and run it again, never here.
`);
/** GitHub Pages serves a custom domain only while this file names it. */
write("CNAME", `${new URL(BASE).host}\n`);
const copy = (from: string, to: string) => cpSync(path.join(ROOT, from), path.join(out, to));
const captions = JSON.parse(read(KIT, "screenshots/captions.json")) as Record<string, Record<string, Words>>;
const TITLE_FACE = path.join(ROOT, "scripts/art/menus/fonts/passion-one-900.woff2");

const browser = await chromium.launch();
try {
  const tab = await browser.newPage();
  /** How wide each letter of the headlines is, in ems: a headline's lines are set to fill their column. */
  const wide = await tab.evaluate(async (data) => {
    document.fonts.add(await new FontFace("Title", `url(data:font/woff2;base64,${data})`).load());
    const pen = document.createElement("canvas").getContext("2d")!;
    pen.font = "100px Title";
    return Object.fromEntries(Array.from({ length: 0x250 - 0x20 }, (_, i) => String.fromCharCode(i + 0x20)).map((c) => [c, pen.measureText(c).width / 100]));
  }, readFileSync(TITLE_FACE).toString("base64"));
  const widthOf = (line: string) => [...line].reduce((sum, c) => sum + wide[c], 0);

  for (const lang of Object.keys(LANGS) as Locale[]) {
    await loadCatalog(lang);
    const titles = Object.fromEntries(Object.entries(captions).map(([id, by]) => [id, by[LANGS[lang].shots]]));
    for (const page of PAGES) {
      const file = `${LANGS[lang].at}${page}index.html`;
      const up = "../".repeat(file.split("/").length - 1);
      write(file, shell({ lang, page, up, title: titleOf(page, lang), body: page === "" ? homeOf(ROOT, lang, up, titles, widthOf) : bodyOf(page, lang, up) }));
    }
    for (const screen of ["1-table", "4-formats", "5-tutorial"]) copy(`website/${lang}/${screen}.webp`, `screens/${lang}/${screen}.webp`);
    mkdirSync(path.join(out, "share"), { recursive: true });
    await framed(browser, ROOT, SHARE, titles["1-table"], SHARE.stage, path.join(out, "share", `${lang}.jpg`));
  }
  write("icon.webp", await webpOf(tab, readFileSync(path.join(ROOT, "assets/images/icon.png")), "png", ICON_W));
  for (const file of HOME_ART) {
    if (file === LOGO) write(servedArt(file), await webpOf(tab, readFileSync(path.join(ROOT, file)), "webp", Infinity));
    else copy(file, servedArt(file));
  }
} finally {
  await browser.close();
}
write("licences/index.html", shell({ lang: "en", page: "", up: "../", licences: true, title: translate("en", "legal.licences"), body: slab(markdownToHtml(THIRD_PARTY_NOTICES)) }));
write("site.css", CSS);
write(".nojekyll", "");
copy("public/apple-touch-icon.png", "apple-touch-icon.png");
for (const face of FACES) copy(`public/fonts/${face}.woff2`, `fonts/${face}.woff2`);
copy(path.relative(ROOT, TITLE_FACE), "fonts/passion-one-900.woff2");
copy("assets/fonts/SpecialGothic.OFL.txt", "fonts/OFL.txt");
copy("scripts/art/menus/fonts/PassionOne.OFL.txt", "fonts/PassionOne.OFL.txt");
console.log(`the site is in ${out}: commit and push it from there`);
