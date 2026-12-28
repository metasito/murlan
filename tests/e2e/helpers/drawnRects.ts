// Reading the table the browser drew against the rects `tableRects` solved: the selectors each rect is
// drawn by, the union of what they match, and how each box is held to its rect.
import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { fits, type Box, type Fit } from "../../helpers/drawnFit";
import type { DrawnName, Rect, RectName, TableRects } from "../../../components/tableRects";
import type { PillWords } from "../../../components/table/scorePillModel";

/** A seat's name with the count beside it: the solver prices the two as one line. */
const NAME_SEL = ':is([data-testid="seat-name"], [data-testid="seat-card-count"])';
export const DRAWN: Partial<Record<RectName, { sel: string; fit: Fit }>> = {
  menu: { sel: '[data-testid="control-rail"] > div:first-child [role="button"]', fit: "same" },
  hudTurn: { sel: '[data-testid="notice-turn"]', fit: "words" },
  exchange: { sel: '[data-testid="exchange-words"]', fit: "same" },
  scorePill: { sel: '[data-testid="score-pill-plate"]', fit: "same" },
  seatTop: { sel: '[data-testid="top-seat"] [data-testid="seat-ring"]', fit: "same" },
  seatLeft: { sel: '[data-testid="side-seat-left"] [data-testid="seat-ring"]', fit: "same" },
  seatRight: { sel: '[data-testid="side-seat-right"] [data-testid="seat-ring"]', fit: "same" },
  nameTop: { sel: `[data-testid="top-seat"] ${NAME_SEL}`, fit: "line" },
  nameLeft: { sel: `[data-testid="side-seat-left"] ${NAME_SEL}`, fit: "line" },
  nameRight: { sel: `[data-testid="side-seat-right"] ${NAME_SEL}`, fit: "line" },
  fanTop: { sel: '[data-testid="top-seat"] [data-testid="seat-back"]', fit: "same" },
  fanLeft: { sel: '[data-testid="side-seat-left"] [data-testid="seat-back"]', fit: "same" },
  fanRight: { sel: '[data-testid="side-seat-right"] [data-testid="seat-back"]', fit: "same" },
  pile: { sel: '[data-testid="pile-card"]', fit: "same" },
  handZone: { sel: '[data-testid="hand-zone"]', fit: "same" },
  passa: { sel: '[data-testid="btn-passa-box"]', fit: "same" },
  gioca: { sel: '[data-testid="btn-gioca-box"]', fit: "same" },
  hand: { sel: '[data-testid="hand-row"] [data-testid="card-box"]', fit: "same" },
};
export const BADGE_SEL = ':is([data-testid="notice-passed"], [data-testid="notice-away"])';
/** The seats' rings, names and badges: what a badge moves, and the badge itself. */
export const BADGES: Partial<Record<RectName, { sel: string; fit: Fit }>> = {
  ...Object.fromEntries((["seatTop", "seatLeft", "seatRight", "nameTop", "nameLeft", "nameRight"] as const).map((name) => [name, DRAWN[name]!])),
  badgeTop: { sel: `[data-testid="top-seat"] ${BADGE_SEL}`, fit: "words" },
  badgeLeft: { sel: `[data-testid="side-seat-left"] ${BADGE_SEL}`, fit: "words" },
  badgeRight: { sel: `[data-testid="side-seat-right"] ${BADGE_SEL}`, fit: "words" },
};
/** The corner keys; the right one stands only on the online table. */
export const CORNER_KEYS: Partial<Record<RectName, { sel: string; fit: Fit }>> = {
  menu: DRAWN.menu,
  reactions: { sel: '[data-testid="reaction-trigger"]', fit: "same" },
};
export interface Drawn { boxes: Partial<Record<RectName, Box>>; clip: Rect | null; sentence: string; /** The score pill's words as the table's own `onLayout` reports them; none off a match. */ score: PillWords }

/** Each rect as the union of what its selector matched; a scrolled hand as the part its window shows. */
export async function drawn(page: Page, rects: Partial<Record<RectName, { sel: string; fit: Fit }>>): Promise<Drawn> {
  return page.evaluate((specs: Record<string, { sel: string; fit: Fit }>) => {
    /** Words at linear advances: set LARGE times over in the same face, case, tracking and features, a hinted advance is off by a LARGEth of a pixel. */
    const LARGE = 64;
    const linear = (el: Element, words: string) => {
      const cs = getComputedStyle(el);
      const probe = document.createElement("span");
      Object.assign(probe.style, {
        position: "absolute",
        visibility: "hidden",
        whiteSpace: "pre",
        fontFamily: cs.fontFamily,
        fontWeight: cs.fontWeight,
        fontStyle: cs.fontStyle,
        fontVariantNumeric: cs.fontVariantNumeric,
        fontFeatureSettings: cs.fontFeatureSettings,
        fontKerning: cs.fontKerning,
        textTransform: cs.textTransform,
        fontSize: `${parseFloat(cs.fontSize) * LARGE}px`,
        letterSpacing: `${(parseFloat(cs.letterSpacing) || 0) * LARGE}px`,
      });
      probe.lang = el.closest("[lang]")?.getAttribute("lang") ?? "";
      probe.textContent = words;
      document.body.appendChild(probe);
      const w = probe.getBoundingClientRect().width / LARGE;
      probe.remove();
      return w;
    };
    const union = (rs: DOMRect[]) => {
      const live = rs.filter((r) => r.width > 0 && r.height > 0);
      if (live.length === 0) return null;
      const x = Math.min(...live.map((r) => r.left));
      const y = Math.min(...live.map((r) => r.top));
      return { x, y, w: Math.max(...live.map((r) => r.right)) - x, h: Math.max(...live.map((r) => r.bottom)) - y };
    };
    /** A key off its turn stands faded out below its place, and rises into it: it is judged at the place. */
    const atItsPlace = (el: Element) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      const slot = el.closest('[data-testid="passa-slot"], [data-testid="gioca-slot"]');
      const cs = slot && getComputedStyle(slot);
      const risen = cs && cs.opacity === "0" && cs.transform !== "none" ? new DOMMatrixReadOnly(cs.transform).f : 0;
      return new DOMRect(x, y - risen, width, height);
    };
    const wordsIn = (el: Element) => {
      const read = el.cloneNode(true) as Element;
      read.querySelectorAll('[data-testid="notice-cards"]').forEach((c) => c.remove());
      return read.textContent ?? "";
    };
    const boxes: Record<string, Box> = {};
    for (const [name, { sel, fit }] of Object.entries(specs)) {
      const els = [...document.querySelectorAll(sel)];
      const r = union(els.map(atItsPlace));
      if (!r) continue;
      boxes[name] = r;
      if (fit === "same") continue;
      const sizes = els.flatMap((e) => [e, ...e.querySelectorAll("*")]).map((e) => parseFloat(getComputedStyle(e).fontSize));
      let [drawnW, linearW] = [0, 0];
      for (const e of els)
        for (let walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), node = walk.nextNode(); node; node = walk.nextNode()) {
          if (!node.textContent) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          drawnW += range.getBoundingClientRect().width;
          linearW += linear(node.parentElement!, node.textContent);
        }
      boxes[name].text = { words: els.map((e) => wordsIn(e)).join(""), em: Math.max(...sizes), drawn: drawnW, linear: linearW };
    }
    const window = document.querySelector('[data-testid="hand-window"]');
    const c = window && getComputedStyle(window).overflowX !== "visible" ? window.getBoundingClientRect() : null;
    const total = document.querySelector<HTMLElement>('[data-testid="score-pill-total"]');
    const placed = total?.previousElementSibling?.firstElementChild as HTMLElement | null | undefined;
    return {
      boxes,
      score: total ? { ...(placed && { place: placed.offsetWidth }), total: total.offsetWidth } : {},
      clip: c && { x: c.left, y: c.top, w: c.width, h: c.height },
      sentence: document.querySelector('[data-testid="notice-turn"]')?.textContent ?? "",
    };
  }, rects as Record<string, { sel: string; fit: Fit }>) as Promise<Drawn>;
}

export async function settled(page: Page, rects = DRAWN): Promise<Drawn> {
  let previous = "";
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await drawn(page, rects));
        const still = now === previous;
        previous = now;
        return still;
      },
      { message: "the table never came to rest", timeout: 15_000, intervals: [250] }
    )
    .toBe(true);
  return drawn(page, rects);
}

const clipTo = (r: Rect, c: Rect | null): Rect => {
  if (!c) return r;
  const x = Math.max(r.x, c.x);
  const y = Math.max(r.y, c.y);
  return { x, y, w: Math.min(r.x + r.w, c.x + c.w) - x, h: Math.min(r.y + r.h, c.y + c.h) - y };
};
const at = (r: Rect) => `${r.x.toFixed(1)},${r.y.toFixed(1)} ${r.w.toFixed(1)}x${r.h.toFixed(1)}`;

export function misfits(got: Drawn, want: TableRects, rects = DRAWN): string[] {
  const bad: string[] = [];
  for (const [name, spec] of Object.entries(rects) as [RectName, { fit: Fit }][]) {
    const solved = want.rects[name];
    const raw = got.boxes[name];
    const box = raw && name === "hand" ? { ...raw, ...clipTo(raw, got.clip) } : raw;
    if (!solved !== !box) bad.push(`${name}: drawn ${box ? at(box) : "nothing"}, solver ${solved ? at(solved) : "nothing"}`);
    else if (solved && box && !fits[spec.fit](box, solved, { align: want.aligns[name], overcount: want.overcount[name], capped: want.capped[name] })) {
      const words = box.text && ` (words ${box.text.drawn.toFixed(1)} drawn, ${box.text.linear.toFixed(1)} linear; overcount ${want.overcount[name]?.toFixed(1)})`;
      bad.push(`${name}: drawn ${at(box)}, solver ${at(solved)}${words ?? ""}`);
    }
  }
  return bad;
}


/** What each of the table's things is drawn by: every pixel of it, its side and its hat included. */
const SEEN: Partial<Record<DrawnName | "cloth", string>> = {
  cloth: '[data-testid="table-cloth"]',
  menuKey: '[data-testid="control-rail"] > div:first-child [role="button"] > *',
  reactionsKey: '[data-testid="reaction-trigger"] > *',
  score: '[data-testid="score-pill-plate"]',
  sentence: '[data-testid="notice-turn"]',
  refusal: '[data-testid="notice-rejectFloat"]',
  passaKey: '[data-testid="btn-passa-box"]',
  giocaKey: ':is([data-testid="btn-gioca-box"], [data-testid="key-clock"])',
  giocaCount: '[data-testid="key-clock-count"]',
  handCards: '[data-testid="hand-row"] [data-testid="card-box"]',
  pileCards: '[data-testid="pile-card"]',
  ...Object.fromEntries(
    (["Top", "Left", "Right"] as const).flatMap((side) => {
      const seat = side === "Top" ? '[data-testid="top-seat"]' : `[data-testid="side-seat-${side.toLowerCase()}"]`;
      return [
        [`figure${side}`, `${seat} [data-testid="figure-bust"]`],
        [`ring${side}`, `${seat} :is([data-testid="seat-disc"], [data-testid="seat-turn-clock"], [data-testid="seat-turn-ring"])`],
        [`seconds${side}`, `${seat} [data-testid="seat-seconds"]`],
        [`held${side}`, `${seat} [data-testid="seat-back"]`],
        [`call${side}`, `${seat} ${NAME_SEL}`],
        [`mark${side}`, `${seat} ${BADGE_SEL}`],
      ];
    })
  ),
};

/** The table's things as the browser draws them, a figure by the pixels of its picture down to the eyes, which its hand may come up to. */
export async function seenRects(page: Page): Promise<Partial<Record<DrawnName | "cloth", Rect>>> {
  return page.evaluate(async (specs: Record<string, string>) => {
    const SOLID = 40;
    // Chromium rounds to 64ths of a point, once for each box a thing stands in.
    const GRAIN = 4 / 64;
    /** Where each row of a picture begins and ends to be seen, in shares of it. */
    const known = new Map<string, { y: number; x0: number; x1: number }[]>();
    const inked = async (src: string) => {
      const at = known.get(src);
      if (at) return at;
      const img = new Image();
      img.src = src;
      await img.decode();
      const [w, h] = [img.naturalWidth, img.naturalHeight];
      const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
      const pen = canvas.getContext("2d")!;
      pen.drawImage(img, 0, 0);
      const { data } = pen.getImageData(0, 0, w, h);
      const rows: { y: number; x0: number; x1: number }[] = [];
      for (let y = 0; y < h; y++) {
        let [x0, x1] = [w, 0];
        for (let x = 0; x < w; x++) if (data[4 * (y * w + x) + 3]! > SOLID) [x0, x1] = [Math.min(x0, x), x + 1];
        if (x1 > 0) rows.push({ y: y / h, x0: x0 / w, x1: x1 / w }, { y: (y + 1) / h, x0: x0 / w, x1: x1 / w });
      }
      known.set(src, rows);
      return rows;
    };
    /** Where a point of `el` is drawn, from shares of its box: its middle is its bounding box's however it is turned. */
    const drawnFrom = (el: HTMLElement, r: DOMRect) => {
      let turned = new DOMMatrix();
      for (let up: Element | null = el; up; up = up.parentElement) {
        const { transform } = getComputedStyle(up);
        if (transform !== "none") turned = new DOMMatrix(transform).multiply(turned);
      }
      const [w, h] = [parseFloat(getComputedStyle(el).width), parseFloat(getComputedStyle(el).height)];
      return (x: number, y: number) => {
        const [dx, dy] = [(x - 0.5) * w, (y - 0.5) * h];
        return { x: r.left + r.width / 2 + turned.a * dx + turned.c * dy, y: r.top + r.height / 2 + turned.b * dx + turned.d * dy };
      };
    };
    const out: Record<string, { x: number; y: number; w: number; h: number }> = {};
    for (const [name, sel] of Object.entries(specs)) {
      const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const slot = el.closest('[data-testid="passa-slot"], [data-testid="gioca-slot"]');
        const moved = slot && getComputedStyle(slot).opacity === "0" && getComputedStyle(slot).transform !== "none" ? new DOMMatrixReadOnly(getComputedStyle(slot).transform).f : 0;
        const box = { x0: r.left, y0: r.top - moved, x1: r.right, y1: r.bottom - moved };
        const src = name.startsWith("figure") ? (el instanceof HTMLImageElement ? el : el.querySelector("img"))?.src : undefined;
        if (src) {
          const rows = await inked(src);
          const at = drawnFrom(el as HTMLElement, r);
          const medal = el.closest('[data-testid="figure"]')!.getBoundingClientRect();
          const eyes = medal.top + medal.height * 0.62;
          const points = rows.flatMap(({ y, x0, x1 }) => [at(x0, y), at(x1, y)]).filter((p) => p.y <= eyes);
          Object.assign(box, { x0: Math.min(...points.map((p) => p.x)), x1: Math.max(...points.map((p) => p.x)), y0: Math.min(...points.map((p) => p.y)), y1: Math.max(...points.map((p) => p.y)) });
        }
        boxes.push(box);
      }
      if (boxes.length === 0) continue;
      const [x, y] = [Math.min(...boxes.map((b) => b.x0)), Math.min(...boxes.map((b) => b.y0))];
      const [w, h] = [Math.max(...boxes.map((b) => b.x1)) - x, Math.max(...boxes.map((b) => b.y1)) - y];
      out[name] = { x: x + GRAIN, y: y + GRAIN, w: w - 2 * GRAIN, h: h - 2 * GRAIN };
    }
    return out;
  }, SEEN as Record<string, string>);
}
