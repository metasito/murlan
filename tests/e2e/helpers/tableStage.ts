// The table on an 874×402 stage, each plate read as its box and computed paint.
import type { Browser, Page } from "@playwright/test";
import { sideContext } from "./seededTables";
import { openCaptureState, resumeSaved } from "./offlineSeed";
import type { OfflineSave } from "../../../lib/offlineSave";
import type { CaptureState } from "../../../lib/captureStates";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ShadowLayer = { colour: string; rgb: number[]; alpha: number; black: boolean; x: number; y: number; blur: number; spread: number; inset: boolean };

/** A computed `box-shadow` as its layers, lengths in the order CSS gives them; `none` has none. */
export function shadowLayers(css: string): ShadowLayer[] {
  if (css === "none") return [];
  return css.split(/,(?![^(]*\))/).map((part) => {
    const colour = /rgba?\([^)]*\)/.exec(part)?.[0] ?? "";
    const [r, g, b, a = 1] = (/\(([^)]*)\)/.exec(colour)?.[1] ?? "").split(",").map(Number);
    const [x = NaN, y = NaN, blur = 0, spread = 0] = part.replace(colour, "").match(/-?[\d.]+(?=px)/g)?.map(Number) ?? [];
    return { colour, rgb: [r, g, b], alpha: a, black: r === 0 && g === 0 && b === 0, x, y, blur, spread, inset: /\binset\b/.test(part) };
  });
}

export interface PlatePaint {
  box: Rect;
  fill: string;
  edge: string;
  /** Of `run` where one is named, else of the plate's first text run. */
  ink: string;
  fontSize: number;
  radius: number;
  glow: { color: string; blur: number } | null;
  opacity: number;
}

export interface Stage {
  page: Page;
  plate: (selector: string, run?: string) => Promise<PlatePaint | null>;
  /** `text`: each element's text as laid out, whatever its line height, where a name's line box differs by side. */
  boxes: (selector: string, text?: boolean) => Promise<Rect[]>;
  close: () => Promise<void>;
}

export const stage = (page: Page): Stage => ({
  page,
  plate: (selector, run) => readPlate(page, selector, run ?? null),
  boxes: (selector, text = false) =>
    page.evaluate(
      ([selector, text]) => {
        const rectOf = (el: Element) => {
          if (!text) return el.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getBoundingClientRect();
        };
        return [...document.querySelectorAll(selector)]
          .map(rectOf)
          .filter((r) => r.width > 0 && r.height > 0)
          .map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height }));
      },
      [selector, text] as const
    ),
  close: () => page.context().close(),
});

export async function appAt(
  browser: Browser,
  baseURL: string,
  state: CaptureState,
  viewport?: { width: number; height: number }
): Promise<Stage> {
  const page = await (await sideContext(browser, baseURL)).newPage();
  if (viewport) await page.setViewportSize(viewport);
  await openCaptureState(page, baseURL, state);
  return stage(page);
}

/** A saved game resumed with every bot held, for a state no capture state is. */
export async function appResumed(browser: Browser, baseURL: string, save: OfflineSave): Promise<Stage> {
  const page = await (await sideContext(browser, baseURL)).newPage();
  await resumeSaved(page, baseURL, save, { holdTurn: true });
  return stage(page);
}

function readPlate(page: Page, selector: string, run: string | null): Promise<PlatePaint | null> {
  return page.evaluate(
    ([selector, run]) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const inked = run
        ? el.querySelector(run)
        : [el, ...el.querySelectorAll("*")].find((n) =>
            [...n.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && c.textContent!.trim() !== "")
          );
      if (run && !inked) throw new Error(`${selector} has no ${run}`);
      const ink = getComputedStyle(inked ?? el);
      let opacity = 1;
      for (let n: Element | null = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
      const corner = cs.borderTopLeftRadius;
      const radius = corner.endsWith("%") ? (parseFloat(corner) / 100) * r.width : parseFloat(corner);
      return {
        box: { x: r.left, y: r.top, w: r.width, h: r.height },
        fill: cs.backgroundColor,
        edge: cs.borderTopColor,
        ink: ink.color,
        fontSize: parseFloat(ink.fontSize),
        radius: Math.min(radius, r.height / 2),
        shadow: cs.boxShadow,
        opacity,
      };
    },
    [selector, run] as const
  ).then((read) => {
    if (!read) return null;
    const { shadow, ...paint } = read;
    const layers = shadowLayers(shadow);
    if (layers.length > 1 || layers.some((l) => l.inset)) throw new Error(`${selector} casts ${shadow}, not one outset glow`);
    const glow = layers.map((l) => ({ color: l.colour, blur: l.blur }))[0] ?? null;
    return { ...paint, glow };
  });
}
