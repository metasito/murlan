// The web's effects layer: a plain 2D canvas that stays mounted and draws only while something flies; no CanvasKit.
import { useEffect, useRef, useState } from "react";
import { PixelRatio } from "react-native";
import { Asset } from "expo-asset";
import { whenIdle } from "@/lib/chunk";
import type { PictureSource } from "@/lib/pictures";
import type { Rect } from "@/components/tableLayout";
import { burstIdle, type BurstScene } from "./burstScene";
import { RIM_ART } from "./clothRect";
import type { EffectsProps } from "./effects";
import { tableRng } from "./particles";
import { D, DRAW_STRIDE, SHEET, TINTED } from "./particleSprites";
import { KNOT_TURNS, RIM_MIDDLE, RIM_PATH, RIM_STROKES } from "./rimBand";
import { PIECES_ART } from "./tableArt";
import { useBurst } from "./useBurst";

/** A denser canvas than this costs more to clear than its small shapes gain. */
const MAX_DENSITY = 1.5;

const offscreen = (width: number, height: number): HTMLCanvasElement => Object.assign(document.createElement("canvas"), { width, height });

async function brought(): Promise<HTMLImageElement> {
  const picture = PIECES_ART() as PictureSource;
  const image = document.createElement("img");
  image.src = typeof picture === "number" ? Asset.fromModule(picture).uri : picture.uri;
  await image.decode();
  return image;
}

/** The picture on a canvas of its own, so that no burst waits for its decode. */
function sheetOf(paint: Paint): HTMLCanvasElement | null {
  if (!paint.sheet && paint.picture) {
    paint.sheet = offscreen(SHEET.width, SHEET.height);
    paint.sheet.getContext("2d")!.drawImage(paint.picture, 0, 0);
  }
  return paint.sheet;
}

/** The sheet's cells that take a colour, in that colour. */
function tinted(sheet: HTMLCanvasElement, rgb: string): HTMLCanvasElement {
  const { x, y, w, h } = TINTED;
  const out = offscreen(w, h);
  const c = out.getContext("2d")!;
  c.drawImage(sheet, x, y, w, h, 0, 0, w, h);
  c.globalCompositeOperation = "source-in";
  c.fillStyle = `rgb(${rgb})`;
  c.fillRect(0, 0, w, h);
  return out;
}

interface Paint { picture: HTMLImageElement | null; sheet: HTMLCanvasElement | null; rows: Map<string, HTMLCanvasElement> }

let rimLine: Path2D | null = null;

/** The rim's light, as one line in one gradient that turns with it. A browser without that gradient leaves it out. */
function paintRim(c: CanvasRenderingContext2D, light: Float32Array, rim: Rect, density: number) {
  if (!c.createConicGradient) return;
  rimLine = rimLine ?? new Path2D(RIM_PATH);
  const k = (density * rim.w) / RIM_ART.rimW;
  c.setTransform(k, 0, 0, k, density * rim.x, density * rim.y);
  const along = c.createConicGradient(Math.PI, RIM_MIDDLE.x, RIM_MIDDLE.y);
  KNOT_TURNS.forEach((turn, i) => {
    const o = 4 * i;
    along.addColorStop(turn, `rgba(${Math.round(255 * light[o])},${Math.round(255 * light[o + 1])},${Math.round(255 * light[o + 2])},${light[o + 3].toFixed(3)})`);
  });
  c.strokeStyle = along;
  for (const stroke of RIM_STROKES) {
    c.globalAlpha = stroke.light;
    c.lineWidth = stroke.wide;
    c.stroke(rimLine);
  }
}

function paintScene(c: CanvasRenderingContext2D, cv: HTMLCanvasElement, scene: BurstScene, paint: Paint, rim: Rect, density: number) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, cv.width, cv.height);
  if (scene.bands.length > 0) paintRim(c, scene.rim, rim, density);
  const draws = scene.d;
  const { live } = scene.s;
  // The dust lies on the cloth: it goes under the pieces, which are thrown before it.
  for (let n = 0; n < 2 * live; n++) {
    const d = (n % live) * DRAW_STRIDE;
    if (!draws[d + D.a] || draws[d + D.y] >= TINTED.y !== n < live) continue;
    let from = paint.sheet!;
    let y = draws[d + D.y];
    if (y >= TINTED.y) {
      const rgb = `${Math.round(draws[d + D.r] * 255)},${Math.round(draws[d + D.g] * 255)},${Math.round(draws[d + D.b] * 255)}`;
      const row = paint.rows.get(rgb) ?? tinted(from, rgb);
      paint.rows.set(rgb, row);
      from = row;
      y -= TINTED.y;
    }
    c.setTransform(density * draws[d + D.scos], density * draws[d + D.ssin], -density * draws[d + D.ssin], density * draws[d + D.scos], density * draws[d + D.tx], density * draws[d + D.ty]);
    c.globalAlpha = draws[d + D.a];
    c.drawImage(from, draws[d + D.x], y, draws[d + D.w], draws[d + D.h], 0, 0, draws[d + D.w], draws[d + D.h]);
  }
  c.globalAlpha = 1;
}

export function ParticleLayer({ room, rains: _rains, ...props }: EffectsProps) {
  const { rim } = props;
  const [rng] = useState(tableRng);
  const paint = useRef<Paint>({ picture: null, sheet: null, rows: new Map() });
  const canvas = useRef<HTMLCanvasElement | null>(null);
  /** The canvas's pixels a point: kept from where it is sized, since asking the page for its width lays it out in the middle of a frame. */
  const drawnAt = useRef(1);
  const lies = useRef(rim);
  const density = Math.min(MAX_DENSITY, PixelRatio.get());
  const [draw] = useState(() => (scene: BurstScene) => {
    const cv = canvas.current;
    const c = cv?.getContext?.("2d");
    if (!cv || !c || !sheetOf(paint.current)) return;
    paintScene(c, cv, scene, paint.current, lies.current, drawnAt.current);
    // Shown empty, the browser still keeps a screen's worth of memory for it and as much again for what lies over it.
    cv.style.visibility = burstIdle(scene) ? "hidden" : "visible";
  });
  useBurst(props, { draw, rng });
  useEffect(() => {
    lies.current = rim;
  }, [rim]);
  // Its sheet is made once the opening table leaves a moment for it, or by a burst before that. A table whose picture does not come plays on without its pieces.
  useEffect(() => {
    let callOff: (() => void) | undefined;
    let gone = false;
    brought().then(
      (picture) => {
        paint.current.picture = picture;
        if (!gone) callOff = whenIdle(() => void sheetOf(paint.current));
      },
      () => {}
    );
    return () => {
      gone = true;
      callOff?.();
    };
  }, []);
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    cv.width = Math.round(room.width * density);
    cv.height = Math.round(room.height * density);
    drawnAt.current = cv.width / room.width;
  }, [room.width, room.height, density]);

  return (
    <canvas
      ref={canvas}
      data-testid="particles"
      aria-hidden
      style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", pointerEvents: "none", visibility: "hidden" }}
    />
  );
}
