/**
 * node homecard.cjs <renders>: the cards of the menu, turned as they stand there, one as it is chosen (`front`) and one as it
 * waits its turn (`wait`). Reads frame.png and finish.py's pane_*.png and foil_*.png in <renders>, writes card_<mode>_<side>.png.
 */
const { chromium } = require("playwright");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const W = 700;
const COLOUR = { online: "#2F62FF", friends: "#FF2F86", bots: "#FF4A14", pass: "#0FCDBA" };
/** The card's own window, shut, while it waits. */
const SHUT = { online: "#0C2390,#07134F", friends: "#7A0D47,#3E0524", bots: "#8E2408,#470D02", pass: "#056058,#022F2B" };
/** Turned 9 degrees and 16: how far each layer slides, in pixels at W. */
const SIDES = {
  front: { edge: 6.87, pane: [22.17, 1.03], walls: [6.1, 3.99, 1.88], sheen: 6.48, foil: -7.38 },
  wait: { edge: 12.44, pane: [161, 0.84], walls: [11.04, 7.23, 3.41], sheen: 7.9, foil: -6.34 },
};

const page = (renders, mode, side) => {
  const { edge, pane, walls, sheen, foil } = SIDES[side];
  const file = (name) => pathToFileURL(join(renders, name + ".png")).href;
  const edges = Array.from({ length: 9 }, (_, i) => {
    const core = i > 2 && i < 6 ? " core" : "";
    return `<div class="edge${core}" style="transform:translateX(${(edge * (9 - i)) / 9}px)"></div>`;
  });
  const steps = walls.map((x, i) => `<div class="wall" style="border-color:${["#07070a", "#0e0f13", "#17181d"][i]};transform:translateX(${x}px)"></div>`);
  return `<!doctype html><style>
    * { box-sizing: border-box; margin: 0 }
    html { --w: ${W}px; --c: ${COLOUR[mode]}; background: transparent }
    .card { position: absolute; left: calc(var(--w) * .04); top: calc(var(--w) * .04); width: var(--w); height: calc(var(--w) * 1.4) }
    .card *, .window * { position: absolute }
    .edge { inset: 0; border-radius: calc(var(--w) * .092); background: linear-gradient(165deg, #5b5c67, #26272d 30%, #15161a 70%, #3a3b43) }
    .core { background: var(--c) }
    .window { inset: calc(var(--w) * .045); border-radius: calc(var(--w) * .052); overflow: hidden; background: #0a0a10 }
    .pane { left: calc(var(--w) * -.195); top: calc(var(--w) * -.195); width: calc(var(--w) * 1.3); height: calc(var(--w) * 1.7) }
    .wall { inset: calc(var(--w) * -.3); border: calc(var(--w) * .3) solid; border-radius: calc(var(--w) * .352) }
    .shut { inset: 0; background: linear-gradient(${SHUT[mode]}) }
    .shine { left: -60%; top: -10%; width: 220%; height: 120% }
    .frame { left: -15%; top: -10.714%; width: 130%; height: 121.43% }
    .foil { inset: 0; border-radius: calc(var(--w) * .092); overflow: hidden; mask: url(${file("frame")}) 50% 50% / 130% 121.43% }
  </style><div class="card">${edges.join("")}<div class="window">
    <img class="pane" src="${file("pane_" + mode)}" style="transform:translateX(${pane[0]}px) scale(${pane[1]})">${steps.join("")}
    ${side === "wait" ? '<div class="shut"></div>' : ""}
    <img class="shine" src="${file("foil_" + mode)}" style="opacity:.2;transform:translateX(${sheen}%)">
  </div><img class="frame" src="${file("frame")}">
  <div class="foil"><img class="shine" src="${file("foil_" + mode)}" style="transform:translateX(${foil}%)"></div></div>`;
};

(async () => {
  if (!process.argv[2]) throw new Error("node homecard.cjs <renders>");
  const renders = resolve(process.argv[2]);
  const work = mkdtempSync(join(renders, "card-"));
  // A mask is only read from the page's own origin, so the page is a file beside its pictures and files may read each other.
  const browser = await chromium.launch({ args: ["--allow-file-access-from-files"] });
  try {
    const tab = await browser.newPage({ viewport: { width: 1.08 * W, height: 1.48 * W }, deviceScaleFactor: 2 });
    for (const mode of Object.keys(COLOUR)) {
      for (const side of Object.keys(SIDES)) {
        const html = join(work, `${mode}-${side}.html`);
        writeFileSync(html, page(renders, mode, side));
        await tab.goto(pathToFileURL(html).href, { waitUntil: "networkidle" });
        await tab.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
        await tab.screenshot({ path: join(renders, `card_${mode}_${side}.png`), omitBackground: true });
      }
    }
  } finally {
    await browser.close();
    rmSync(work, { recursive: true, force: true });
  }
})();
