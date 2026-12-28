import { useEffect, useRef, useState } from "react";
import { PixelRatio } from "react-native";
import { Asset } from "expo-asset";
import type { FrameInfo } from "react-native-reanimated";
import { useDuring } from "@/lib/motion";
import { ATLAS, BACK, BACK_CELL, CARD, CARDS, CELL, FACES, isFace, PROOF_MS, proofPose, proofShade, SHADES, type ProofProps } from "./model";

const QUADS = CARDS + SHADES;
const FLOATS = 5;
/** Black for the shades, in the strip under the cells. */
const INK = { x: 2, y: CELL.h * 2 + 2, w: 4, h: 4 };
const cellOf = (n: number) => ({ x: (n % CELL.across) * CELL.w, y: Math.floor(n / CELL.across) * CELL.h, w: CELL.w, h: CELL.h });

let sheet: Promise<HTMLCanvasElement> | null = null;
function sheetOf(): Promise<HTMLCanvasElement> {
  sheet ??= (async () => {
    const cv = Object.assign(document.createElement("canvas"), { width: ATLAS.w, height: ATLAS.h });
    const c = cv.getContext("2d")!;
    await Promise.all(
      [...FACES, BACK].map(async (picture, n) => {
        const image = document.createElement("img");
        image.src = Asset.fromModule(picture).uri;
        await image.decode();
        const { x, y, w, h } = cellOf(n);
        c.drawImage(image, x, y, w, h);
      })
    );
    c.fillStyle = "black";
    c.fillRect(0, CELL.h * 2, 8, 8);
    return cv;
  })();
  return sheet;
}

type Drawer = (ms: number) => void;

function drawn2d(cv: HTMLCanvasElement, atlas: HTMLCanvasElement, { scene, w, h }: ProofProps, density: number): Drawer {
  const c = cv.getContext("2d")!;
  return (ms) => {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, cv.width, cv.height);
    c.fillStyle = "black";
    for (let s = 0; s < SHADES; s++) {
      c.globalAlpha = proofShade(scene, s, ms);
      c.fillRect(0, 0, cv.width, cv.height);
    }
    c.globalAlpha = 1;
    for (let i = CARDS - 1; i >= 0; i--) {
      const p = proofPose(scene, i, ms, w, h);
      const cos = density * p.scale * Math.cos(p.turn);
      const sin = density * p.scale * Math.sin(p.turn);
      const from = cellOf(isFace(i) ? i : BACK_CELL);
      c.setTransform(cos, sin, -sin, cos, density * p.x, density * p.y);
      c.drawImage(atlas, from.x, from.y, from.w, from.h, -CARD.w / 2, -CARD.h / 2, CARD.w, CARD.h);
    }
  };
}

const VERTEX = "attribute vec2 at; attribute vec2 from; attribute float light; uniform vec2 size; varying vec2 uv; varying float a; void main() { uv = from; a = light; gl_Position = vec4(at.x / size.x * 2.0 - 1.0, 1.0 - at.y / size.y * 2.0, 0.0, 1.0); }";
const FRAGMENT = "precision mediump float; uniform sampler2D sheet; varying vec2 uv; varying float a; void main() { gl_FragColor = texture2D(sheet, uv) * a; }";

function drawnGl(cv: HTMLCanvasElement, atlas: HTMLCanvasElement, { scene, w, h }: ProofProps): Drawer {
  const gl = cv.getContext("webgl", { alpha: true, antialias: false, depth: false, powerPreference: "low-power" })!;
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
  for (const way of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, way, gl.LINEAR);
  const points = new Float32Array(QUADS * 4 * FLOATS);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, points.byteLength, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(Array.from({ length: QUADS }, (_, q) => [0, 1, 2, 2, 1, 3].map((n) => 4 * q + n)).flat()), gl.STATIC_DRAW);
  ([["at", 2, 0], ["from", 2, 2], ["light", 1, 4]] as const).forEach(([name, size, offset]) => {
    const where = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(where);
    gl.vertexAttribPointer(where, size, gl.FLOAT, false, 4 * FLOATS, 4 * offset);
  });
  gl.uniform2f(gl.getUniformLocation(program, "size"), w, h);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.viewport(0, 0, cv.width, cv.height);

  const quad = (q: number, x: number, y: number, cos: number, sin: number, hw: number, hh: number, from: { x: number; y: number; w: number; h: number }, light: number) => {
    for (let n = 0; n < 4; n++) {
      const right = n & 1;
      const low = n >> 1;
      const dx = right ? hw : -hw;
      const dy = low ? hh : -hh;
      const o = (4 * q + n) * FLOATS;
      points[o] = x + dx * cos - dy * sin;
      points[o + 1] = y + dx * sin + dy * cos;
      points[o + 2] = (from.x + right * from.w) / ATLAS.w;
      points[o + 3] = (from.y + low * from.h) / ATLAS.h;
      points[o + 4] = light;
    }
  };
  const cells = Array.from({ length: BACK_CELL + 1 }, (_, n) => cellOf(n));
  return (ms) => {
    for (let s = 0; s < SHADES; s++) quad(s, w / 2, h / 2, 1, 0, w / 2, h / 2, INK, proofShade(scene, s, ms));
    for (let i = CARDS - 1; i >= 0; i--) {
      const p = proofPose(scene, i, ms, w, h);
      quad(SHADES + CARDS - 1 - i, p.x, p.y, Math.cos(p.turn), Math.sin(p.turn), (p.scale * CARD.w) / 2, (p.scale * CARD.h) / 2, cells[isFace(i) ? i : BACK_CELL], 1);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, points);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, QUADS * 6, gl.UNSIGNED_SHORT, 0);
  };
}

export function ProofSurface(props: ProofProps) {
  const { way, scene, w, h } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const density = PixelRatio.get();
  const run = useRef<{ draw: Drawer; ms: number } | null>(null);
  const [step] = useState(() => (frame: FrameInfo): boolean => {
    const now = run.current;
    if (!now) return false;
    now.ms += frame.timeSincePreviousFrame ?? 0;
    now.draw(now.ms);
    return now.ms < PROOF_MS[scene];
  });
  const wake = useDuring(step);
  useEffect(() => {
    let live = true;
    void sheetOf().then((atlas) => {
      const cv = canvas.current;
      if (!live || !cv) return;
      run.current = { draw: way === "gl" ? drawnGl(cv, atlas, { way, scene, w, h }) : drawn2d(cv, atlas, { way, scene, w, h }, density), ms: 0 };
      wake();
    });
    return () => {
      live = false;
      run.current = null;
    };
  }, [way, scene, w, h, density, wake]);
  return <canvas ref={canvas} width={Math.round(w * density)} height={Math.round(h * density)} style={{ position: "absolute", left: 0, top: 0, width: w, height: h, pointerEvents: "none" }} />;
}
