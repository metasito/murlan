// The web's effects layer: a plain 2D canvas that stays mounted and draws only while something flies; no CanvasKit.
import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { PixelRatio } from "react-native";
import type { FrameInfo } from "react-native-reanimated";
import { traceOnset, useTraceSource } from "@/lib/e2eTrace";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useDuring } from "@/lib/motion";
import { isBombTier } from "@/components/impact";
import { RingLook } from "@/lib/theme";
import { burstIdle, createBurstScene, landInto, stepBurst, throwInto, type BurstScene } from "./burstScene";
import { landedOf, type EffectsProps } from "./effects";
import { tableRng } from "./particles";
import { CELLS, D, DRAW_STRIDE, ENAMEL, HALO, pieceFaces, SHEET, SPARK_LEN } from "./particleSprites";
import { useLandingReaction } from "./useLandingReaction";

/** A denser canvas than this costs more to clear than its small shapes gain. */
const MAX_DENSITY = 1.5;

function bakeSheet(): HTMLCanvasElement {
  const sheet = document.createElement("canvas");
  sheet.width = SHEET.width;
  sheet.height = SHEET.height;
  const c = sheet.getContext("2d")!;
  for (const cell of CELLS) {
    const x = cell.x + cell.cx;
    const y = cell.y + cell.cy;
    c.fillStyle = c.strokeStyle = "#fff";
    if (cell.path) {
      const g = c.createLinearGradient(0, -cell.r, 0, cell.r);
      ENAMEL.forEach(([at, grey]) => g.addColorStop(at, grey));
      const outline = new Path2D(cell.path);
      pieceFaces(cell.r).forEach(({ across, layers }, f) => {
        for (const { dx, dy, grey } of layers) {
          c.setTransform(across, 0, 0, 1, x + dx, y + f * cell.h + dy);
          c.fillStyle = grey ?? g;
          c.fill(outline);
        }
      });
      c.setTransform(1, 0, 0, 1, 0, 0);
    } else if (cell.shape === "spark") {
      c.lineWidth = 2 * cell.r;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + SPARK_LEN, y);
      c.stroke();
    } else {
      const r = cell.shape === "ember" ? cell.r * (1 + HALO) : cell.r;
      if (cell.shape !== "dot") {
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(255,255,255,${cell.shape === "ember" ? 0.55 : 1})`);
        g.addColorStop(cell.shape === "ember" ? 0.35 : 0.5, `rgba(255,255,255,${cell.shape === "ember" ? 0.16 : 0.45})`);
        g.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = g;
      }
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
      if (cell.shape === "ember") {
        c.fillStyle = "#fff";
        c.beginPath();
        c.arc(x, y, cell.r, 0, Math.PI * 2);
        c.fill();
      }
    }
  }
  return sheet;
}

function tinted(white: HTMLCanvasElement, rgb: string): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = white.width;
  out.height = white.height;
  const c = out.getContext("2d")!;
  c.drawImage(white, 0, 0);
  c.globalCompositeOperation = "multiply";
  c.fillStyle = `rgb(${rgb})`;
  c.fillRect(0, 0, out.width, out.height);
  c.globalCompositeOperation = "destination-in";
  c.drawImage(white, 0, 0);
  return out;
}

interface Paint { white: HTMLCanvasElement | null; sheets: Map<string, HTMLCanvasElement> }

function paintRings(c: CanvasRenderingContext2D, scene: BurstScene, { x, y, w, h, corner }: EffectsProps["cloth"], k: number) {
  c.save();
  c.beginPath();
  c.roundRect(x, y, w, h + corner, corner);
  c.clip();
  for (const { r, opacity } of scene.rings) {
    if (!opacity) continue;
    c.globalAlpha = opacity;
    for (const line of RingLook) {
      c.lineWidth = line.width * k;
      c.strokeStyle = line.col;
      c.beginPath();
      c.arc(scene.x, scene.y, Math.max(0, r + line.off * k), 0, Math.PI * 2);
      c.stroke();
    }
  }
  c.restore();
}

function paintScene(c: CanvasRenderingContext2D, cv: HTMLCanvasElement, scene: BurstScene, paint: Paint, density: number, cloth: EffectsProps["cloth"], k: number) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, cv.width, cv.height);
  c.setTransform(density, 0, 0, density, 0, 0);
  if (scene.ringing >= 0) paintRings(c, scene, cloth, k);
  const draws = scene.d;
  for (let i = 0; i < scene.s.live; i++) {
    const d = i * DRAW_STRIDE;
    if (!draws[d + D.a]) continue;
    const rgb = `${Math.round(draws[d + D.r] * 255)},${Math.round(draws[d + D.g] * 255)},${Math.round(draws[d + D.b] * 255)}`;
    let sheet = paint.sheets.get(rgb);
    if (!sheet) paint.sheets.set(rgb, (sheet = tinted(paint.white!, rgb)));
    c.setTransform(density * draws[d + D.scos], density * draws[d + D.ssin], -density * draws[d + D.ssin], density * draws[d + D.scos], density * draws[d + D.tx], density * draws[d + D.ty]);
    c.globalAlpha = draws[d + D.a];
    c.drawImage(sheet, draws[d + D.x], draws[d + D.y], draws[d + D.w], draws[d + D.h], 0, 0, draws[d + D.w], draws[d + D.h]);
  }
  c.globalAlpha = 1;
}

export function ParticleLayer({ ref, room, cloth, scale, dust, landing, layer }: EffectsProps) {
  const [scene] = useState(createBurstScene);
  const [rng] = useState(tableRng);
  const paint = useRef<Paint>({ white: null, sheets: new Map() });
  const place = useRef({ cloth, scale });
  const reduced = usePrefersReducedMotion();
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const density = Math.min(MAX_DENSITY, PixelRatio.get());
  const [frame] = useState(() => (info: FrameInfo): boolean => {
    const at = place.current;
    stepBurst(scene, info.timeSincePreviousFrame ?? 0, at.cloth.w);
    const cv = canvas.current;
    const c = cv?.getContext?.("2d");
    if (cv && c) paintScene(c, cv, scene, paint.current, cv.width / cv.clientWidth, at.cloth, at.scale);
    return !burstIdle(scene);
  });
  const wake = useDuring(frame, false);
  // Baked at mount, outside any burst: the offscreen draws it takes are not a turn's.
  useEffect(() => {
    if (!paint.current.white) paint.current.white = bakeSheet();
  }, []);
  useEffect(() => {
    place.current = { cloth, scale };
  }, [cloth, scale]);
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    cv.width = Math.round(room.width * density);
    cv.height = Math.round(room.height * density);
  }, [room.width, room.height, density]);
  useLandingReaction(landing, (l) => {
    "worklet";
    if (reduced || l.catchUp) return;
    landInto(scene, landedOf(l, scale), dust, scale, rng);
    wake();
    if (isBombTier(l.tier)) traceOnset("moment", "bombFx");
  });
  useImperativeHandle(ref, () => ({
    emit(spawns) {
      if (reduced) return;
      throwInto(scene, spawns);
      wake();
    },
  }), [scene, reduced, wake]);

  useTraceSource("live", useCallback(() => scene.s.live, [scene]));
  useTraceSource("dropped", useCallback(() => scene.s.dropped, [scene]));

  return (
    <canvas
      ref={canvas}
      data-testid="particles"
      aria-hidden
      style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: layer }}
    />
  );
}
