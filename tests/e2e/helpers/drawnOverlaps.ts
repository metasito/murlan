// What a menu screen draws, thing by thing, and which of them touch: words as their ink, keys and plates as
// their faces, pictures as their own opaque pixels, each cut to what its scrollers show.
import type { Page } from "@playwright/test";

/** Things drawn over one another on purpose, each as one: what is inside it is its own business. */
const ONE_THING = [
  "button",
  '[role="button"]',
  '[role="switch"]',
  '[role="radiogroup"]',
  '[role="tablist"]',
  '[role="slider"]',
  // Home's hand of cards, the pile with the cards on their way to it, and a seat of the lesson's table: medal, hat and held cards.
  '[data-testid="home-play"]',
  '[data-testid="pile-area"]',
  '[data-testid^="side-seat-"]',
  '[data-testid="portrait"]',
  // The player's own card, with the key that changes its figure on its corner.
  '[data-testid="own-portrait"]',
  // A place at a table: who sits there, their name and the key under it.
  '[data-testid^="room-place"]',
  '[data-testid^="room-seat-"]',
  '[data-testid="code-board"]',
  '[data-testid="card-fan"]',
  '[data-testid="card-box"]',
  '[data-testid="figure"]',
  '[data-testid^="tutorial-card-"]',
].join(",");

/** Pairs of things less than `AIR` apart, each named, with where they meet. */
export async function drawnOverlaps(page: Page, under = "body"): Promise<string[]> {
  return page.evaluate(
    async ({ ONE_THING, under }) => {
      const AIR = 1;
      const backs = (dark: Element, el: Element) => dark.matches('[data-testid="frame-dark"]') && el.closest('[data-testid="portrait"]')?.parentElement === dark.parentElement;
      const CARD = '[data-testid="card-box"], [data-testid^="tutorial-card-"]';
      /** Fainter than this a pixel is a shadow. */
      const SOLID = 110;
      type Box = { l: number; t: number; r: number; b: number };
      type Thing = { el: Element; owner: Element; name: string; box: Box; solid?: (x: number, y: number) => boolean; order: number };
      const cut = (a: Box, b: Box): Box => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });
      /** A plate something stands on. */
      const holds = (a: Box, b: Box) => a.l <= b.l + 1 && a.t <= b.t + 1 && a.r >= b.r - 1 && a.b >= b.b - 1;
      const real = (b: Box) => b.r - b.l > 1 && b.b - b.t > 1;
      const whole = (r: DOMRect): Box => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });
      const screen: Box = { l: 0, t: 0, r: innerWidth, b: innerHeight };
      /** What the scrollers and clips over `el` leave to see of `box`. */
      const seen = (el: Element, box: Box) => {
        let left = cut(box, screen);
        for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible" || getComputedStyle(p).overflowY !== "visible") left = cut(left, whole(p.getBoundingClientRect()));
        return left;
      };
      const shown = (el: Element) => {
        let faint = 1;
        for (let p: Element | null = el; p; p = p.parentElement) faint *= Number(getComputedStyle(p).opacity);
        return faint > 0.05;
      };
      const alphas = new Map<string, Promise<{ w: number; h: number; at: Uint8ClampedArray }>>();
      const alphaOf = (src: string) => {
        if (!alphas.has(src))
          alphas.set(
            src,
            (async () => {
              const img = new Image();
              img.src = src;
              await img.decode();
              const c = document.createElement("canvas");
              c.width = img.naturalWidth;
              c.height = img.naturalHeight;
              const g = c.getContext("2d")!;
              g.drawImage(img, 0, 0);
              return { w: c.width, h: c.height, at: g.getImageData(0, 0, c.width, c.height).data };
            })()
          );
        return alphas.get(src)!;
      };
      const pen = document.createElement("canvas").getContext("2d")!;
      const things: Thing[] = [];
      const root = document.querySelector(under)!;
      const covers = [...document.querySelectorAll('[role="dialog"],[aria-modal="true"]')].filter((d) => d.getBoundingClientRect().width > 0);
      const top = covers.at(-1) ?? root;
      let order = 0;
      for (const el of top.querySelectorAll("*")) {
        order++;
        if (!el.checkVisibility({ visibilityProperty: true }) || el.closest('[data-testid="notification-banner"], [data-testid="menu-more-below"], [data-testid="table-cloth"]')) continue;
        const cs = getComputedStyle(el);
        const owner = (() => {
          let one: Element = el;
          for (let p: Element | null = el; p && p !== top; p = p.parentElement) if (p.matches(ONE_THING)) one = p;
          return one;
        })();
        const said = owner.getAttribute("aria-label") ?? owner.getAttribute("data-testid");
        const add = (name: string, box: Box, solid?: Thing["solid"]) => {
          const left = seen(el, box);
          if (real(left) && shown(el)) things.push({ el, owner, name: said && owner !== el ? `${said} › ${name}` : name, box: left, solid, order });
        };
        for (const node of el.childNodes) {
          if (node.nodeType !== Node.TEXT_NODE || !node.textContent!.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          pen.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
          const m = pen.measureText(node.textContent!);
          const scale = el instanceof HTMLElement && el.offsetHeight ? el.getBoundingClientRect().height / el.offsetHeight : 1;
          for (const line of range.getClientRects()) {
            const base = line.top + (line.height - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) * scale) / 2 + m.fontBoundingBoxAscent * scale;
            add(`"${node.textContent!.trim().slice(0, 40)}"`, { l: line.left, r: line.right, t: base - m.actualBoundingBoxAscent * scale, b: base + m.actualBoundingBoxDescent * scale });
          }
        }
        const r = el.getBoundingClientRect();
        if (el instanceof HTMLImageElement) {
          // Light and shade, which lie on the ground under what is told apart here.
          if (/shadow|depth|light_|lamp_/.test(el.currentSrc || el.src)) continue;
          if (!el.naturalWidth || (r.width >= innerWidth && r.height >= innerHeight)) continue;
          const { w, h, at } = await alphaOf(el.currentSrc || el.src);
          const size = getComputedStyle(el.previousElementSibling ?? el).backgroundSize;
          const fit = size === "contain" ? Math.min(r.width / w, r.height / h) : 0;
          const drawn = fit ? { l: r.left + (r.width - w * fit) / 2, t: r.top + (r.height - h * fit) / 2, kx: fit, ky: fit } : { l: r.left, t: r.top, kx: r.width / w, ky: r.height / h };
          const solid = (x: number, y: number) => {
            const [ix, iy] = [Math.floor((x - drawn.l) / drawn.kx), Math.floor((y - drawn.t) / drawn.ky)];
            return ix >= 0 && iy >= 0 && ix < w && iy < h && at[(iy * w + ix) * 4 + 3] > SOLID;
          };
          const holder = el.parentElement!;
          things.push({ el: holder, owner: owner === el ? holder : owner, name: `${said && owner !== el ? `${said} › ` : ""}picture ${(el.currentSrc || el.src).split("/").at(-1)!.split(".")[0]}`, box: seen(el, whole(r)), solid, order });
          continue;
        }
        const face = (cs.backgroundColor !== "rgba(0, 0, 0, 0)" && !/, 0(\.[0-3]\d*)?\)$/.test(cs.backgroundColor)) || cs.backgroundImage.startsWith("linear-gradient");
        if (face && !(r.width >= innerWidth * 0.95 && r.height >= innerHeight * 0.95)) add(el.getAttribute("data-testid") ?? "face", whole(r));
      }
      const met: string[] = [];
      const told = new Set<string>();
      for (let i = 0; i < things.length; i++)
        for (let j = i + 1; j < things.length; j++) {
          const [a, b] = [things[i], things[j]];
          if (a.owner === b.owner || a.owner.contains(b.owner) || b.owner.contains(a.owner) || a.el.contains(b.el) || b.el.contains(a.el)) continue;
          // Cards held or laid together lie over one another; what else touches one is told.
          if (a.owner.matches(CARD) && b.owner.matches(CARD)) continue;
          // The dark behind an absent player's portrait is that portrait's own.
          if (backs(a.el, b.el) || backs(b.el, a.el)) continue;
          if (!a.solid && a.name.endsWith("face") && holds(a.box, b.box)) continue;
          const at = cut({ l: a.box.l - AIR, t: a.box.t - AIR, r: a.box.r + AIR, b: a.box.b + AIR }, b.box);
          if (at.r <= at.l || at.b <= at.t) continue;
          if (a.solid || b.solid) {
            let touch = false;
            for (let y = at.t + 0.5; y < at.b && !touch; y++) for (let x = at.l + 0.5; x < at.r && !touch; x++) touch = (a.solid?.(x, y) ?? true) && (b.solid?.(x, y) ?? true);
            if (!touch) continue;
          }
          const key = `${a.name} × ${b.name}`;
          if (told.has(key)) continue;
          told.add(key);
          met.push(`${key} at ${Math.round(at.l)},${Math.round(at.t)} ${Math.round(at.r - at.l)}x${Math.round(at.b - at.t)}`);
        }
      return met;
    },
    { ONE_THING, under }
  );
}
