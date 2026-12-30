/**
 * The pages of the public site, which `site.ts` writes.
 *
 * Every word comes from this repository: the legal pages from legal/PRIVACY.md and legal/TERMS.md, the rest from
 * the store pictures' captions and website/. No script, no cookie, nothing fetched from elsewhere, and every link a
 * reader can press relative, but for the 404 page's; only what a search engine or a shared link reads names the site's address.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Colors, Enamel, Font, Menu, RoomGround } from "../../lib/tokens.ts";
import { escapeHtml } from "../../server/http/escapeHtml.ts";
import { markdownToHtml } from "../../server/http/markdownHtml.ts";
import { THIRD_PARTY_NOTICES } from "../../server/http/thirdPartyNotices.ts";
import { loadCatalog, translate, type Locale } from "../../shared/i18n.ts";
import { SEATS_MAX, SEATS_MIN } from "../../shared/seats.ts";
import { SHARE } from "./designs.ts";
import { LEGAL_SOURCES } from "./legal.ts";
import { GAME_URL, HOME_CSS } from "./siteHome.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const KIT = path.join(ROOT, "store");
const BRAND = "Murlan Royale";
const EMAIL = "support@murlanroyale.com";

const LANGS: Record<Locale, { named: string; at: string; texts: string; shots: string; region: string }> = {
  en: { named: "English", at: "", texts: "metadata/en-US", shots: "en-US", region: "en_US" },
  it: { named: "Italiano", at: "it/", texts: "metadata/it", shots: "it", region: "it_IT" },
  sq: { named: "Shqip", at: "sq/", texts: "sq", shots: "sq", region: "sq_AL" },
};
/** `about` is what a search result says of each page. */
const WORDS: Record<Locale, { support: string; languages: string; hosted: string; who: string; translated: string; about: Record<Exclude<Page, "">, string> }> = {
  en: {
    about: {
      "support/": "Help with Murlan Royale: accounts, a forgotten password, deleting your account, a copy of your data, reporting a player and how to write to us.",
      "privacy/": "What Murlan Royale and its server collect, why, how long it is kept and how to have it deleted.",
      "terms/": "The rules for using Murlan Royale: your account, fair play, what we may do, who may play and how to stop.",
      "delete-account/": "How to delete your Murlan Royale account, in the app or by email, and what is deleted and when.",
    },
    support: "Support",
    languages: "Language",
    who: "Murlan Royale is made by Ylber Meta, Switzerland.",
    hosted: "This site sets no cookies and runs no scripts. GitHub hosts it and receives its visitors' IP addresses",
    translated: "",
  },
  it: {
    about: {
      "support/": "Aiuto per Murlan Royale: account, password dimenticata, eliminazione dell'account, copia dei tuoi dati, segnalazione di un giocatore e come scriverci.",
      "privacy/": "Quali dati raccolgono Murlan Royale e il suo server, perché, per quanto tempo restano e come farli eliminare.",
      "terms/": "Le regole per usare Murlan Royale: il tuo account, il gioco corretto, che cosa possiamo fare, chi può giocare e come smettere.",
      "delete-account/": "Come eliminare il tuo account Murlan Royale, dall'app o per email, e che cosa viene eliminato e quando.",
    },
    support: "Assistenza",
    languages: "Lingua",
    who: "Murlan Royale è fatto da Ylber Meta, Svizzera.",
    hosted: "Questo sito non usa cookie né script. Lo ospita GitHub, che riceve gli indirizzi IP di chi lo visita",
    translated: "Traduzione del testo inglese, che fa fede.",
  },
  sq: {
    about: {
      "support/": "Ndihmë për Murlan Royale: llogaria, fjalëkalimi i harruar, fshirja e llogarisë, kopja e të dhënave, raportimi i një lojtari dhe si të na shkruash.",
      "privacy/": "Cilat të dhëna mbledhin Murlan Royale dhe serveri i tij, pse, sa kohë ruhen dhe si t'i fshish.",
      "terms/": "Rregullat për të përdorur Murlan Royale: llogaria jote, loja e ndershme, çfarë mund të bëjmë ne, kush mund të luajë dhe si të largohesh.",
      "delete-account/": "Si ta fshish llogarinë tënde në Murlan Royale, në aplikacion ose me email, dhe çfarë fshihet e kur.",
    },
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
@media (max-width: 480px) { .brand span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; } header > nav { gap: 0 13px; } .lost .go { flex-direction: column; align-items: flex-start; } }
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

const NOT_FOUND = "404.html";

/** JSON-LD: data a search engine reads and no browser runs. The site is named on its root alone, where Google looks for it. */
function structured(lang: Locale, about: string): string {
  const game = {
    "@context": "https://schema.org",
    "@type": ["VideoGame", "WebApplication"],
    name: BRAND,
    url: GAME_URL,
    description: about,
    image: `${BASE}share/${lang}.jpg`,
    applicationCategory: "GameApplication",
    operatingSystem: "Any",
    gamePlatform: "Web browser",
    inLanguage: Object.keys(LANGS),
    numberOfPlayers: { "@type": "QuantitativeValue", minValue: SEATS_MIN, maxValue: SEATS_MAX },
    offers: { "@type": "Offer", price: 0 },
  };
  const site = { "@context": "https://schema.org", "@type": "WebSite", name: BRAND, url: BASE };
  return (LANGS[lang].at === "" ? [site, game] : [game]).map((data) => `<script type="application/ld+json">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>\n`).join("");
}

const alternates = (page: Page) =>
  [...(Object.keys(LANGS) as Locale[]).map((l) => [l, LANGS[l].at]), ["x-default", ""]].map(([l, at]) => `<link rel="alternate" hreflang="${l}" href="${BASE}${at}${page}">\n`).join("");

/** `alone`: the address of a page there is one of, whatever the language, which says itself what it is `about`. */
type Alone = { alone: "licences/" | typeof NOT_FOUND; about: string } | { alone?: undefined; about?: undefined };
function siteShell({ lang, page, title, body, up, alone, about: said }: { lang: Locale; page: Page; title: string; body: string; up: string } & Alone): string {
  const { at } = LANGS[lang];
  const link = (to: Page) => `${up}${at}${to}` || "./";
  const here = (on: boolean) => (on && !alone ? ' aria-current="page"' : "");
  const home = page === "" && !alone;
  const slogan = read(KIT, LANGS[lang].texts, "subtitle.txt");
  const named = home ? `${BRAND} – ${slogan}` : `${title} – ${BRAND}`;
  const w = WORDS[lang];
  const about = said ?? (page === "" ? read(KIT, LANGS[lang].texts, "promotional_text.txt") : w.about[page]);
  const address = `${BASE}${alone ?? `${at}${page}`}`;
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
${alone === NOT_FOUND ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${address}">`}
${alone ? "" : alternates(page)}${home ? structured(lang, about) : ""}<link rel="icon" href="${up}icon.webp">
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

/** One of the site's pages but the home page: `file` is where it is written. */
function innerPage(page: Exclude<Page, "">, lang: Locale): { file: string; html: string } {
  const file = `${LANGS[lang].at}${page}index.html`;
  const up = "../".repeat(file.split("/").length - 1);
  return { file, html: siteShell({ lang, page, up, title: titleOf(page, lang), body: bodyOf(page, lang, up) }) };
}

/** What GitHub Pages answers any address it has no file for, at any depth: so every link starts at the root. */
async function notFoundPage(): Promise<string> {
  const langs = Object.keys(LANGS) as Locale[];
  await Promise.all(langs.map(loadCatalog));
  const said = langs.map((lang) => {
    const { play } = JSON.parse(read(ROOT, "website", lang, "home.json")) as { play: string };
    const level = lang === "en" ? "h1" : "h2";
    return `<section class="lost" lang="${lang}">
<${level}>${escapeHtml(translate(lang, "notFound.screenTitle"))}</${level}>
<p>${escapeHtml(translate(lang, "notFound.title"))}</p>
<p class="go"><a class="key" href="${GAME_URL}">${escapeHtml(play)}</a> <a href="/${LANGS[lang].at}">${BRAND} – ${LANGS[lang].named}</a></p>
</section>`;
  });
  return siteShell({ lang: "en", page: "", up: "/", alone: NOT_FOUND, about: translate("en", "notFound.title"), title: translate("en", "notFound.screenTitle"), body: slab(said.join("\n")) });
}

const licencesPage = () =>
  siteShell({
    lang: "en",
    page: "",
    up: "../",
    alone: "licences/",
    about: "The open-source software and fonts Murlan Royale is built with, and the licence of each.",
    title: translate("en", "legal.licences"),
    body: slab(markdownToHtml(THIRD_PARTY_NOTICES)),
  });

const ROBOTS = `User-agent: *
Allow: /

Sitemap: ${BASE}sitemap.xml
`;
const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...Object.values(LANGS).flatMap(({ at }) => PAGES.map((page) => at + page)), "licences/"].map((at) => `<url><loc>${BASE}${at}</loc></url>`).join("\n")}
</urlset>
`;

export { BASE, CSS, FACES, innerPage, KIT, LANGS, licencesPage, notFoundPage, PAGES, read, ROBOTS, ROOT, siteShell, SITEMAP, titleOf };
