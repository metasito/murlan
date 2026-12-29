/**
 * The public site App Store Connect links to, as static files: `npm run store:site -- <folder>`.
 *
 * Every word comes from this repository: the legal pages from docs/PRIVACY.md and docs/TERMS.md, the home
 * pages from the store texts, the rest from docs/app-store/site/. The folder is the site's own
 * repository, so nothing is edited there. No script, no cookie, and every link relative, so the site works under
 * any address.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { Colors, Enamel, Font, Menu, RoomGround } from "../../lib/tokens.ts";
import { escapeHtml } from "../../server/http/escapeHtml.ts";
import { markdownToHtml } from "../../server/http/markdownHtml.ts";
import { THIRD_PARTY_NOTICES } from "../../server/http/thirdPartyNotices.ts";
import { loadCatalog, translate, type Locale } from "../../shared/i18n.ts";
import type { Words } from "./frame.ts";
import { SITE_MARK, siteFolderProblem } from "./kit.ts";
import { LEGAL_SOURCES, staleTranslations } from "./legal.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const KIT = path.join(ROOT, "docs/app-store");
const BRAND = "Murlan Royale";
const EMAIL = "info@ylbermeta.ch";
const PICTURE_W = 1600;

const LANGS: Record<Locale, { named: string; at: string; texts: string; shots: string }> = {
  en: { named: "English", at: "", texts: "metadata/en-US", shots: "en-US" },
  it: { named: "Italiano", at: "it/", texts: "metadata/it", shots: "it" },
  sq: { named: "Shqip", at: "sq/", texts: "sq", shots: "sq" },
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
header { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 20px; padding: 14px 0; }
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
h1 { font-size: 2rem; margin: 0.6rem 0; }
h2 { font-size: 1.4rem; margin: 2rem 0 0.4rem; }
.slab { padding: 12px 22px 24px; margin-bottom: 24px; border-radius: 18px; background: ${Enamel.ground}; box-shadow: inset 0 1px 0 ${Enamel.slab.lip}, 0 4px 0 ${Enamel.slab.side}; overflow-wrap: break-word; }
.hero { padding: 28px 0 8px; }
.hero h1 { font: clamp(2.6rem, 9vw, 5rem)/1 "${Font.display}", system-ui, sans-serif; margin: 0 0 12px; }
.hero p { max-width: 38rem; margin: 0 0 20px; font-size: 1.2rem; }
.lead { font-family: "${Font.name}", system-ui, sans-serif; }
img { max-width: 100%; height: auto; }
.shots { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr)); gap: 16px; margin: 0 0 24px; padding: 0; list-style: none; }
.shots img { display: block; width: 100%; border-radius: 14px; }
ul { padding-left: 1.3rem; }
.shots { padding-left: 0; }
li { margin: 0.3rem 0; }
blockquote { margin: 1rem 0; padding: 0.25rem 1rem; border-radius: 10px; background: ${Colors.fill}; }
code { font: inherit; }
pre { font: inherit; font-size: 0.85rem; white-space: pre-wrap; }
table { display: block; overflow-x: auto; border-collapse: collapse; }
th, td { min-width: 10rem; text-align: left; vertical-align: top; padding: 0.5rem 0.75rem 0.5rem 0; border-bottom: 1px solid ${Colors.edgeSoft}; }
footer { padding: 0 0 32px; font-size: 0.95rem; }
footer p { margin: 0.4rem 0; }
`;

type Page = "" | "support/" | "privacy/" | "terms/";
const PAGES: readonly Page[] = ["", "support/", "privacy/", "terms/"];

const read = (...at: string[]) => readFileSync(path.join(...at), "utf8").trim();
const titleOf = (page: Page, lang: Locale) =>
  page === "support/" ? WORDS[lang].support : page === "" ? BRAND : translate(lang, page === "privacy/" ? "legal.privacyPolicy" : "legal.terms");

/** A store description is plain text: a line with its text right under it is a heading. */
const withHeadings = (text: string) => text.replace(/(^|\n\n)([^\n-][^\n]*)\n(?=[^\n])/g, "$1## $2\n\n");

function shell({ lang, page, title, body, up, licences = false }: { lang: Locale; page: Page; title: string; body: string; up: string; licences?: boolean }): string {
  const { at } = LANGS[lang];
  const link = (to: Page) => `${up}${at}${to}` || "./";
  const here = (on: boolean) => (on && !licences ? ' aria-current="page"' : "");
  const named = title === BRAND ? BRAND : `${title} – ${BRAND}`;
  const w = WORDS[lang];
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(named)}</title>
<meta name="description" content="${escapeHtml(read(KIT, LANGS[lang].texts, "subtitle.txt"))}">
<link rel="icon" href="${up}icon.png">
<link rel="stylesheet" href="${up}site.css">
</head>
<body>
<header>
<a class="brand" href="${link("")}"><img src="${up}icon.png" alt="" width="44" height="44">${BRAND}</a>
<nav>
${PAGES.slice(1).map((to) => `<a href="${link(to)}"${here(to === page)}>${escapeHtml(to === "privacy/" ? translate(lang, "legal.privacyShort") : to === "terms/" ? translate(lang, "legal.termsShort") : titleOf(to, lang))}</a>`).join("\n")}
</nav>
<nav aria-label="${w.languages}">
${(Object.keys(LANGS) as Locale[]).map((l) => `<a href="${`${up}${LANGS[l].at}${page}` || "./"}" lang="${l}" hreflang="${l}"${here(l === lang)}>${LANGS[l].named}</a>`).join("\n")}
</nav>
</header>
<main>
${body}
</main>
<footer>
<p>${w.who} <a href="mailto:${EMAIL}">${EMAIL}</a></p>
<p>${w.hosted} (<a href="${HOSTED_POLICY}">GitHub</a>).</p>
</footer>
</body>
</html>
`;
}

/** A link to a document's file, as the repository reads it, becomes the server's path to it. */
const served = (markdown: string) => markdown.replace(/\]\([./]*(privacy|terms)\.md\)/gi, (_, to: string) => `](/${to.toLowerCase()})`);

/** The legal documents name their siblings by the server's paths; here each is a folder beside this one. */
const linked = (html: string, up: string, at: string) =>
  html
    .replace(/<code>\/(privacy|terms|licences)<\/code>/g, '<a href="/$1">/$1</a>')
    .replace(/href="\/(privacy|terms|licences)"/g, (_, to: string) => `href="${up}${to === "licences" ? "" : at}${to}/"`);

const slab = (html: string) => `<div class="slab">\n${html}\n</div>`;

function bodyOf(page: Page, lang: Locale, up: string, titles: Record<string, Record<string, Words>>): string {
  const { at, texts, shots } = LANGS[lang];
  if (page === "") {
    const pictures = Object.entries(titles).map(([name, by]) => `<li><img src="${up}shots/${shots}/${name}.webp" width="${PICTURE_W}" height="${Math.round((PICTURE_W * 1320) / 2868)}" alt="${escapeHtml(by[shots].title.replaceAll("\n", " "))}"></li>`);
    return `<div class="hero"><h1>${BRAND}</h1>
<p class="lead">${escapeHtml(read(KIT, texts, "subtitle.txt"))}</p>
<p>${escapeHtml(read(KIT, texts, "promotional_text.txt"))}</p></div>
<ul class="shots">
${pictures.join("\n")}
</ul>
${slab(markdownToHtml(withHeadings(read(KIT, texts, "description.txt"))))}`;
  }
  const name = page.slice(0, -1);
  if (name === "support") return slab(linked(markdownToHtml(served(read(KIT, "site", lang, "support.md"))), up, at));
  const source = LEGAL_SOURCES[name as keyof typeof LEGAL_SOURCES];
  const markdown = lang === "en" ? read(ROOT, "docs", source) : read(KIT, "site", lang, `${name}.md`).replace(/^<!--.*-->\s*/, "");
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

const write = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
  writeFileSync(path.join(out, file), text);
};
const captions = JSON.parse(read(KIT, "screenshots/captions.json")) as Record<string, Record<string, Words>>;

for (const lang of Object.keys(LANGS) as Locale[]) {
  await loadCatalog(lang);
  for (const page of PAGES) {
    const file = `${LANGS[lang].at}${page}index.html`;
    const up = "../".repeat(file.split("/").length - 1);
    write(file, shell({ lang, page, up, title: titleOf(page, lang), body: bodyOf(page, lang, up, captions) }));
  }
}
write("licences/index.html", shell({ lang: "en", page: "", up: "../", licences: true, title: translate("en", "legal.licences"), body: slab(markdownToHtml(THIRD_PARTY_NOTICES)) }));
write("site.css", CSS);
write(".nojekyll", "");
write("README.md", `${SITE_MARK}

The pages App Store Connect links to. Everything here is generated by \`npm run store:site\` in
[metasito/murlan](https://github.com/metasito/murlan); change the text there and run it again, never here.
`);
cpSync(path.join(ROOT, "assets/images/icon.png"), path.join(out, "icon.png"));
for (const face of FACES) cpSync(path.join(ROOT, "public/fonts", `${face}.woff2`), path.join(out, "fonts", `${face}.woff2`));
cpSync(path.join(ROOT, "assets/fonts/SpecialGothic.OFL.txt"), path.join(out, "fonts/OFL.txt"));

const browser = await chromium.launch();
try {
  const tab = await browser.newPage();
  for (const { shots } of Object.values(LANGS)) {
    for (const name of Object.keys(captions)) {
      const from = path.join(KIT, "screenshots", shots, "iphone", `large-${name}.jpg`);
      if (!existsSync(from)) throw new Error(`${path.relative(ROOT, from)} is missing: npm run store:shots`);
      const webp = await tab.evaluate(async ([data, w]) => {
        const img = new Image();
        img.src = `data:image/jpeg;base64,${data}`;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = Number(w);
        canvas.height = Math.round((Number(w) * img.height) / img.width);
        const paint = canvas.getContext("2d")!;
        paint.imageSmoothingQuality = "high";
        paint.drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL("image/webp", 0.86).split(",")[1];
      }, [readFileSync(from).toString("base64"), String(PICTURE_W)] as const);
      const to = path.join(out, "shots", shots, `${name}.webp`);
      mkdirSync(path.dirname(to), { recursive: true });
      writeFileSync(to, Buffer.from(webp, "base64"));
    }
  }
} finally {
  await browser.close();
}
console.log(`the site is in ${out}: commit and push it from there`);
