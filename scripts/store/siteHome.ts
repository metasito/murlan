// The public site's home page: one full-width poster a moment, its words live and its art the game's own (designs.ts).
import { readFileSync } from "node:fs";
import path from "node:path";
import { Colors, Enamel, Font } from "../../lib/tokens.ts";
import { BOT_PERSONALITIES, difficultyLabelKey } from "../../lib/game/botPersonalities.ts";
import { escapeHtml } from "../../server/http/escapeHtml.ts";
import { translate, type Locale, type TranslationKey } from "../../shared/i18n.ts";
import { GROUND, SCENES, SCREEN } from "./designs.ts";
import { drawn, SUITS, type Words } from "./frame.ts";

interface Said {
  title: string;
  text: string;
}
/** docs/app-store/site/<language>/home.json; the big headlines are the store pictures' own, in captions.json. */
interface HomeWords {
  play: string;
  soon: string;
  see: string;
  hero: string;
  heroPicture: string;
  bomb: string;
  bombAsk: string;
  price: Said;
  rivals: Said & Record<"luan" | "besnik" | "gent", string>;
  friends: readonly string[];
  formats: readonly string[];
  formatsText: string;
  formatsPicture: string;
  crown: readonly string[];
  learn: string;
  learnPicture: string;
  combos: string;
  close: Said & { note: string };
}

const COMBOS: readonly (readonly [name: string, cards: string])[] = [
  ["single", "king_of_hearts"],
  ["pair", "queen_of_hearts queen_of_spades"],
  ["triple", "jack_of_clubs jack_of_diamonds jack_of_spades"],
  ["straight", "5_of_clubs 6_of_diamonds 7_of_clubs 8_of_diamonds 9_of_spades"],
  ["bomb", "10_of_clubs 10_of_diamonds 10_of_hearts 10_of_spades"],
  ["royalStraight", "9_of_hearts 10_of_hearts jack_of_hearts queen_of_hearts king_of_hearts"],
];
const COMBO_DESC: Record<string, TranslationKey> = {
  single: "rules.comboSingleDesc",
  pair: "rules.comboPairDesc",
  triple: "rules.comboTripleDesc",
  straight: "rules.comboStraightDesc",
  bomb: "rules.comboBombDesc",
  royalStraight: "rules.comboRoyalDesc",
};

/** The web game; the phone apps talk to the same host (`app.json`, `docs/HOSTING.md` § Addresses). */
export const GAME_URL = "https://game.murlanroyale.com/";

/** Where the site keeps a picture of this repository. */
export const servedArt = (file: string) => `art/${path.basename(file)}`;
const face = (card: string) => `assets/images/cards/faces/${card}.webp`;
export const LOGO = "public/logo.webp";
const SUIT = (suit: string) => `assets/images/room/suit_${suit}.webp`;

/** Every picture the home pages show, by its path in this repository. */
export const HOME_ART: readonly string[] = [
  ...new Set([
    LOGO,
    ...SUITS.map(SUIT),
    ...COMBOS.flatMap(([, cards]) => cards.split(" ").map(face)),
    ...Object.values(SCENES).flatMap(({ layers }) => layers.flatMap((l) => (l.kind === "art" ? [l.file] : l.kind === "card" ? [face(l.face)] : []))),
  ]),
];

export function homeOf(root: string, lang: Locale, up: string, titles: Record<string, Words>, widthOf: (line: string) => number): string {
  const w = JSON.parse(readFileSync(path.join(root, "docs/app-store/site", lang, "home.json"), "utf8")) as HomeWords;
  const said = escapeHtml;
  const say = (key: string) => said(translate(lang, key as TranslationKey));

  /** Lines that each fill the width of their column, the last one gold. */
  const title = (words: string, level: "h1" | "h2" = "h2") => {
    const lines = words.split("\n");
    const set = lines.map((line, i) => {
      const caps = line.toLocaleUpperCase(lang);
      return `<span class="line${i === lines.length - 1 ? " gold" : ""}${/[ÀÈÉËÌÒÙ]/.test(caps) ? " high" : ""}" data-line="${said(caps)}" style="--wide:${widthOf(caps).toFixed(3)}">${said(line)}</span>`;
    });
    return `<${level} class="title">${set.join("\n")}</${level}>`;
  };
  const captioned = (id: string, level?: "h1") => `${title(titles[id].title, level)}\n<p class="tag">${said(titles[id].kicker)}</p>`;

  /** A scene's stage pixels become shares of the width it is given. */
  const scene = (name: keyof typeof SCENES, { screen, alt, extra = "", eager }: { screen?: string; alt?: string; extra?: string; eager?: true } = {}) => {
    const { stage, layers } = SCENES[name];
    const phone = screen === undefined ? undefined : { ...SCREEN, src: `${up}screens/${lang}/${screen}.webp` };
    const html = layers
      .map((layer) => drawn(layer, (file) => `${up}${servedArt(file)}`, phone))
      .join("")
      .replace(/(-?[\d.]+)px/g, (_, n: string) => `calc(${+(+n).toFixed(2)}*var(--u))`)
      .replaceAll('width="1" height="1"', 'viewBox="0 0 1 1"')
      .replaceAll("<img ", eager ? "<img " : '<img loading="lazy" ');
    return `<div class="scene" ${alt ? `role="img" aria-label="${said(alt)}"` : 'aria-hidden="true"'} style="--stage:${stage.w};aspect-ratio:${stage.w}/${stage.h}"><div class="stage">${html}${extra}</div></div>`;
  };
  const list = (items: readonly string[]) => `<ul class="keys">\n${items.map((item) => `<li>${said(item)}</li>`).join("\n")}\n</ul>`;
  const field = (name: string, words: string, picture: string, more = "") =>
    `<section class="field ${name}" id="${name}">\n<div class="wrap">\n<div class="words">\n${words}\n</div>\n${picture}\n</div>${more}\n</section>`;
  const bubble = (key: string, at: string) => `<b class="bubble" style="${at}">${say(`reactionLayer.phrase.${key}`)}</b>`;

  const rivals = BOT_PERSONALITIES.map(
    ({ id, name, difficulty }) => `<li class="${id}">
${scene(id)}
<div><h3 class="title"><span class="line" data-line="${name.toUpperCase()}">${name}</span></h3>
<p class="tag">${say(difficultyLabelKey(difficulty))}</p>
<p>${said(w.rivals[id])}</p></div>
</li>`
  );
  const combos = COMBOS.map(
    ([name, cards]) => `<li>
<div class="fan">${cards.split(" ").map((card) => `<img loading="lazy" src="${up}${servedArt(face(card))}" alt="" width="416" height="585">`).join("")}</div>
<h4>${say(`term.combo.${name}`)}</h4>
<p>${say(COMBO_DESC[name])}</p>
</li>`
  );

  return [
    field(
      "hero",
      `<img class="logo" src="${up}${servedArt(LOGO)}" alt="Murlan Royale" width="780" height="508">
${title(titles["1-table"].title, "h1")}
<p class="lead">${said(w.hero)}</p>
<p class="go"><a class="key" href="${GAME_URL}">${said(w.play)}</a> <a href="#bomb">${said(w.see)}</a></p>
<p class="go"><strong class="soon">${said(w.soon)}</strong></p>`,
      scene("hero", { screen: "1-table", alt: w.heroPicture, eager: true })
    ),
    field("bomb", `${captioned("2-bots")}\n<p class="lead">${said(w.bomb)}</p>\n<p class="ask">${said(w.bombAsk)}</p>`, scene("bomb")),
    field("price", `${title(w.price.title)}\n<p class="lead">${said(w.price.text)}</p>`, scene("price")),
    `<section class="field rivals" id="rivals">
<div class="wrap"><div class="words">${title(w.rivals.title)}
<p class="lead">${said(w.rivals.text)}</p></div></div>
<ul class="line-up">
${rivals.join("\n")}
</ul>
</section>`,
    field(
      "friends",
      `${captioned("3-friends")}\n${w.friends.map((line) => `<p class="lead">${said(line)}</p>`).join("\n")}`,
      scene("friends", { extra: bubble("goodLuck", "left:2%;top:4%") + bubble("oneMore", "right:0;top:10%") })
    ),
    field("formats", `${captioned("4-formats")}\n<p class="lead">${said(w.formatsText)}</p>\n${list(w.formats)}`, scene("formats", { screen: "4-formats", alt: w.formatsPicture })),
    field("crown", `${captioned("6-ranking")}\n${list(w.crown)}`, scene("crown")),
    field(
      "learn",
      `${captioned("5-tutorial")}\n<p class="lead">${said(w.learn)}</p>`,
      scene("learn", { screen: "5-tutorial", alt: w.learnPicture }),
      `\n<div class="wrap combos">\n<h3>${said(w.combos)}</h3>\n<ul>\n${combos.join("\n")}\n</ul>\n</div>`
    ),
    field("close", `${title(w.close.title)}\n<p class="tag">${said(w.close.text).replace(/(?<!\.) /g, "&nbsp;")}</p>\n<p class="lead">${said(w.close.note)}</p>\n<p class="go"><a class="key" href="${GAME_URL}">${said(w.play)}</a> <strong class="soon">${said(w.soon)}</strong></p>`, scene("close")),
  ].join("\n");
}

const under = (n: number, colour: string, by: number) => Array.from({ length: n }, (_, i) => `0 ${(((i + 1) * by) / n).toFixed(4)}em 0 ${colour}`).join(",");
const ground = (name: string, [lit, edge, corner]: readonly [string, string, string]) => `.${name} { --deep: ${corner}; background: ${corner} radial-gradient(var(--reach, 130vw 36rem) at var(--light, 50% calc(100% - 15rem)), ${lit}, ${edge} 52%, ${corner}); }`;
const SLOPE = "clamp(16px, 3.4vw, 56px)";
const WIDE = "@media (min-width: 900px)";

export const HOME_CSS = `
@font-face { font-family: "Passion One"; src: url("fonts/passion-one-900.woff2") format("woff2"); font-display: swap; }
.home { padding: 0; background: ${GROUND.RED[2]}; }
.home > header { position: absolute; inset: 0 0 auto; z-index: 2; max-width: 78rem; padding: 14px 20px; }
.home > main { max-width: none; }
.home > footer { max-width: 78rem; padding: 32px 20px 40px; }
.field { position: relative; overflow: clip; margin-top: calc(-1*${SLOPE}); padding: calc(${SLOPE} + 3rem) 0 calc(${SLOPE} + 3rem); clip-path: polygon(0 ${SLOPE}, 100% 0, 100% 100%, 0 100%); }
.field:nth-child(even) { clip-path: polygon(0 0, 100% ${SLOPE}, 100% 100%, 0 100%); }
.wrap { max-width: 78rem; margin: 0 auto; padding: 0 20px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 2.5rem; }
.words { position: relative; z-index: 1; container-type: inline-size; min-width: 0; }
.words::before { content: ""; position: absolute; z-index: -1; inset: -6rem -20px -2.5rem; background: linear-gradient(var(--deep, transparent) 78%, transparent); opacity: .62; }
.lead { margin: 1.1rem 0 0; max-width: 34rem; font-size: clamp(1.15rem, 1rem + 0.6vw, 1.4rem); line-height: 1.45; text-wrap: pretty; }
.title { isolation: isolate; margin: 0; font: 1rem/0.82 "Passion One", system-ui, sans-serif; text-transform: uppercase; transform: rotate(-4deg); transform-origin: 0 50%; filter: drop-shadow(0 0.9rem 1rem rgba(0,0,12,.45)); }
.line { display: block; position: relative; width: max-content; margin-top: 0.1em; font-size: min(calc(94cqi / var(--wide)), var(--tall, 7rem)); background: linear-gradient(#FFFFFF 30%, #E4E5EE 82%); -webkit-background-clip: text; background-clip: text; color: transparent; }
/* A capital with an accent needs the line above to stand clear of it. */
.line + .high { margin-top: 0.24em; }
.gold { background-image: linear-gradient(#FFE34A 18%, ${Colors.action} 52%, #FFB01F 88%); }
.line::before, .line::after { content: attr(data-line); content: attr(data-line) / ""; position: absolute; z-index: -2; left: 0; top: 0; color: #07080D; -webkit-text-stroke: 0.15em #07080D; paint-order: stroke; text-shadow: ${under(6, "#07080D", 0.115)}; }
.line::after { z-index: -1; -webkit-text-stroke: 0; color: #9A9DB0; text-shadow: ${under(5, "#9A9DB0", 0.05)}; }
.gold::after { color: ${Colors.actionSide}; text-shadow: ${under(5, Colors.actionSide, 0.05)}; }
.tag { width: fit-content; margin: 1.6rem 0 0; padding: 0.42em 0.8em 0.46em; border-radius: 0.55em; font: clamp(1.15rem, 1rem + 0.9vw, 1.6rem)/1.15 "${Font.display}", system-ui, sans-serif; color: ${Enamel.ivory.ink}; background: linear-gradient(${Enamel.ivory.lit}, ${Enamel.ivory.foot}); box-shadow: 0 0.14em 0 ${Enamel.ivory.side}, 0 0.8rem 1.4rem rgba(0,0,12,.3); transform: rotate(-4deg); transform-origin: 0 0; text-wrap: balance; }
.ask { margin: 1.1rem 0 0; font: clamp(1.3rem, 1.1rem + 0.9vw, 1.75rem)/1.25 "${Font.display}", system-ui, sans-serif; color: ${Colors.accentTextBright}; text-wrap: balance; }
.keys { display: flex; flex-wrap: wrap; gap: 10px; margin: 1.6rem 0 0; padding: 0; list-style: none; }
.keys li { margin: 0; padding: 0.6em 0.95em; border-radius: 14px; font: clamp(1.05rem, 1rem + 0.3vw, 1.2rem)/1.25 "${Font.name}", system-ui, sans-serif; background: linear-gradient(${Enamel.slab.lit}, ${Enamel.slab.foot}); box-shadow: inset 0 1px 0 ${Enamel.slab.lip}, 0 4px 0 ${Enamel.slab.side}; }
.go { display: flex; flex-wrap: wrap; align-items: center; gap: 1rem 1.6rem; margin: 1.8rem 0 0; }
.soon { font: 1.35rem/1.2 "${Font.display}", system-ui, sans-serif; }
.key { display: inline-flex; align-items: center; min-height: 56px; padding: 0 1.5rem; border-radius: 15px; font: 1.2rem/1 "${Font.display}", system-ui, sans-serif; text-decoration: none; color: ${Colors.actionInk}; background: ${Colors.action}; box-shadow: inset 0 2px 0 ${Colors.actionLit}, 0 5px 0 ${Colors.actionSide}, 0 14px 26px rgba(0,0,12,.35); }
.key:hover { background: ${Colors.accentTextBright}; }
.key:active { transform: translateY(4px); box-shadow: inset 0 2px 0 ${Colors.actionLit}, 0 1px 0 ${Colors.actionSide}; }
.logo { display: block; width: min(15rem, 52vw); margin: 0 0 1.6rem -0.4rem; filter: drop-shadow(0 12px 18px rgba(0,0,12,.45)); }

.scene { container-type: inline-size; width: 100%; max-width: 46rem; margin: 0 auto; min-width: 0; }
.stage { --u: calc(100cqi / var(--stage)); position: relative; height: 100%; }
.stage > *, .art svg { position: absolute; display: block; }
.stage svg { width: var(--u); height: var(--u); }
.stage img { display: block; max-width: none; }
.stage > i { pointer-events: none; }
.piece { background-size: 100% 100%; background-blend-mode: multiply; mask-size: 100% 100%; }
${SUITS.map((suit) => `.${suit} { background-image: url("${servedArt(SUIT(suit))}"); mask-image: url("${servedArt(SUIT(suit))}"); }`).join("\n")}
.device { box-shadow: 0 0 0 calc(3*var(--u)) #05060A, 0 0 0 calc(11*var(--u)) #15171F, 0 0 0 calc(14*var(--u)) #7D8294, 0 0 0 calc(16*var(--u)) #2A2D38, 0 calc(50*var(--u)) calc(80*var(--u)) rgba(0,0,12,.55); }
.device img, .card img { width: 100%; height: 100%; }
.card { box-shadow: 0 0 0 1px rgba(40,30,30,.22), 0 calc(3*var(--u)) 0 ${Colors.cardLip}, 0 calc(20*var(--u)) calc(34*var(--u)) rgba(10,0,10,.4); }
.bubble { padding: 0.5em 0.8em; border-radius: 0.9em; font: clamp(0.95rem, 4cqi, 1.6rem)/1.1 "${Font.display}", system-ui, sans-serif; color: ${Enamel.ivory.ink}; background: ${Enamel.ivory.lit}; box-shadow: 0 0.18em 0 ${Enamel.ivory.side}, 0 0.8rem 1.4rem rgba(0,0,12,.3); }

${ground("hero", GROUND.BLUE)}
${ground("bomb", GROUND.RED)}
${ground("friends", GROUND.PINK)}
${ground("formats", GROUND.TEAL)}
${ground("crown", GROUND.VIOLET)}
${ground("learn", GROUND.BLUE)}
${ground("close", GROUND.RED)}
.learn { --light: 50% 38%; }
.close .soon { font-size: clamp(1.8rem, 1.4rem + 1.8vw, 2.6rem); }
.hero { margin-top: 0; padding-top: 6rem; clip-path: none; }
.price { color: ${Enamel.gold.ink}; background: ${Colors.action}; }
.rivals { padding-bottom: 0; background: #0B0C14; }
.line-up { display: grid; margin: 3rem 0 0; padding: 0; list-style: none; }
.line-up li { --light: 25% 60%; --reach: 65vw 16rem; position: relative; display: grid; grid-template-columns: 1fr 1fr; align-items: center; margin: 0; padding: 24px 20px 0; overflow: clip; font-size: 1.2rem; }
.line-up li > div:last-child { position: relative; z-index: 1; padding-bottom: 24px; }
.line-up .line { --tall: clamp(3.2rem, 15vw, 5rem); font-size: var(--tall); }
.line-up .scene { align-self: end; }
.line-up p { margin-bottom: 0; }
.line-up p:last-child { margin-top: 0.9rem; font-family: "${Font.name}", system-ui, sans-serif; line-height: 1.35; }
.line-up .tag { margin-top: 1rem; font-size: 1.05rem; }
${ground("luan", GROUND.BLUE)}
${ground("besnik", GROUND.VIOLET)}
.line-up .besnik { --light: 75% 60%; }
.besnik .scene { order: 1; }
.line-up .gent { padding-bottom: ${SLOPE}; }
.gent { background: #1A0405 radial-gradient(40rem 34rem at 30% 60%, #B01C08, #4A0804 55%, #1A0405); }
.combos { --card: clamp(3.3rem, 16.5vw, 4.2rem); margin-top: 4rem; gap: 1.6rem; position: relative; }
.combos h3 { margin: 0; font: clamp(1.7rem, 1.3rem + 1.6vw, 2.5rem)/1.1 "${Font.display}", system-ui, sans-serif; }
.combos ul { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2.2rem 1rem; margin: 0; padding: 0; list-style: none; }
.combos li { margin: 0; }
.combos h4 { margin: 1rem 0 0.1rem; font: 1.25rem/1.2 "${Font.display}", system-ui, sans-serif; }
.combos p { margin: 0; line-height: 1.35; }
.fan { display: flex; }
.fan img { flex: none; width: var(--card); height: auto; margin-right: calc(-0.65*var(--card)); border-radius: 5px; box-shadow: 0 0 0 1px rgba(40,30,30,.22), 0 2px 0 ${Colors.cardLip}, 0 8px 14px rgba(0,0,12,.35); }
.fan img:last-child { margin-right: 0; }

${WIDE} {
  .field { --light: 72% 50%; --reach: 60rem 48rem; --tall: 10.5rem; padding-block: calc(${SLOPE} + 4.5rem); }
  .hero { padding-top: 7rem; }
  .wrap { padding: 0 40px; }
  .field > .wrap:first-child { grid-template-columns: 5fr 6fr; align-items: center; gap: 4rem; }
  .friends, .learn { --light: 28% 40%; }
  .words::before { inset: -8rem -2rem; background: radial-gradient(closest-side, var(--deep, transparent) 45%, transparent); opacity: .8; }
  .friends .words, .learn .words, .price .words { order: 1; }
  .friends > .wrap:first-child, .learn > .wrap:first-child, .price > .wrap:first-child { grid-template-columns: 6fr 5fr; }
  .rivals { display: grid; grid-template-columns: 7fr 13fr; padding-block: 0; }
  .rivals > .wrap:first-child { grid-template-columns: 1fr; margin: 0; padding: calc(${SLOPE} + 2rem) 24px 2rem max(40px, 50vw - 36.5rem); }
  .line-up { grid-template-columns: repeat(3, 1fr); margin: 0; }
  .line-up li, .line-up .besnik { --light: 50% 50%; --reach: 34rem 34rem; }
  .line-up li, .line-up .gent { grid-template-columns: 1fr; align-content: end; padding: calc(${SLOPE} + 2.5rem) 24px calc(${SLOPE} + 2rem); }
  .line-up .line { --tall: clamp(2.6rem, 4.8vw, 5rem); }
  .combos { --card: 5rem; }
  .line-up li > div:last-child { padding: 0; margin-top: -1.5rem; }
  .besnik .scene { order: 0; }
  .combos ul { grid-template-columns: repeat(3, 1fr); }
}
@media (min-width: 1200px) { .combos ul { grid-template-columns: repeat(6, auto); justify-content: space-between; } }

@media (prefers-reduced-motion: no-preference) {
  html { scroll-behavior: smooth; }
  .hero .card { animation: dealt .75s cubic-bezier(.16,1,.3,1) backwards; }
  .hero .card:nth-of-type(2) { animation-delay: 70ms; }
  .hero .card:nth-of-type(3) { animation-delay: 140ms; }
  .hero .card:nth-of-type(4) { animation-delay: 210ms; }
  .hero .card:nth-of-type(5) { animation-delay: 280ms; }
  @supports (animation-timeline: view()) {
    .scene { view-timeline: --seen; }
    .bomb .card, .bomb .art, .bomb .stage > svg { animation: burst linear both; animation-timeline: --seen; animation-range: entry 25% cover 42%; }
    .crown .art:last-child { animation: landed linear both; animation-timeline: --seen; animation-range: entry 25% cover 42%; }
    .price .card { animation: taken linear both; animation-timeline: --seen; animation-range: entry 0% cover 60%; }
  }
}
@keyframes dealt { from { translate: 0 55%; rotate: -24deg; scale: .7; } }
@keyframes burst { from { scale: .35; } 80% { scale: 1.06; } }
@keyframes landed { from { translate: 0 -45%; rotate: 16deg; } 85% { translate: 0 3%; } }
@keyframes taken { from { translate: -60% 25%; rotate: -34deg; } }
`;
