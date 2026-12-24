// What the web table shows until CanvasKit is ready (#1252 § Rendering platform): the same
// felt, lit once per lamp target into one DOM canvas, with no per-frame lighting.
import { useEffect, useRef } from "react";
import type { FeltStops } from "@/lib/cosmetics";
import { DESIGN, LIGHT_ABOVE, lightUniforms, type LampTarget, type Pool } from "./lampRig";
import { FELT_GLSL, feltUniforms, QUAD_GLSL, type FeltUniforms } from "./feltShader";

const POOL_RADIUS = 420;
const QUAD = [-1, -1, 1, -1, -1, 1, 1, 1];

interface Program {
  p: WebGLProgram;
  at: Map<string, WebGLUniformLocation | null>;
}

interface FeltRenderer {
  cv: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  felt: Program;
}

let renderer: FeltRenderer | null | undefined;

function uniformAt(gl: WebGLRenderingContext, program: Program, name: string) {
  if (!program.at.has(name)) program.at.set(name, gl.getUniformLocation(program.p, name));
  return program.at.get(name)!;
}

/** One WebGL context for every bake: a page may hold only a few, and the felt compiles once. */
function feltRenderer(): FeltRenderer | null {
  if (renderer?.gl.isContextLost()) renderer = undefined;
  if (renderer !== undefined) return renderer;
  const cv = document.createElement("canvas");
  const gl = cv.getContext("webgl", { premultipliedAlpha: true, antialias: false });
  if (!gl) return (renderer = null);
  const felt = linked(gl, FELT_GLSL);
  if (!felt) return (renderer = null);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(QUAD), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  return (renderer = { cv, gl, felt });
}

function linked(gl: WebGLRenderingContext, fragment: string): Program | null {
  const p = gl.createProgram()!;
  for (const [type, src] of [
    [gl.VERTEX_SHADER, QUAD_GLSL],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, "a");
  gl.linkProgram(p);
  return gl.getProgramParameter(p, gl.LINK_STATUS) ? { p, at: new Map() } : null;
}

function setUniforms(gl: WebGLRenderingContext, program: Program, uniforms: FeltUniforms) {
  gl.useProgram(program.p);
  for (const [name, v] of Object.entries(uniforms)) {
    const at = uniformAt(gl, program, name);
    if (typeof v === "number") gl.uniform1f(at, v);
    else if (v.length === 2) gl.uniform2fv(at, v);
    else gl.uniform3fv(at, v);
  }
}

/** The felt, `null` on a page with no WebGL (the bare gradient, for good), `undefined` when the context was lost mid-draw. */
function drawFelt(width: number, height: number, uniforms: FeltUniforms, px: [number, number]): HTMLCanvasElement | null | undefined {
  const r = feltRenderer();
  if (!r) return null;
  const { cv, gl } = r;
  cv.width = width;
  cv.height = height;
  gl.viewport(0, 0, width, height);
  setUniforms(gl, r.felt, { ...uniforms, uRes: [width, height], uPx: px });
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  return gl.isContextLost() ? undefined : cv;
}

const MAX_DPR = 2;
/** A larger table bakes at this many pixels and its canvas scales up. */
const MAX_BAKED_PIXELS = 4_000_000;
/** About 68 MB of cached felts: every lamp target of a phone's table, and a large table's four seats, whose bakes round to a little over the cap. */
const CACHED_PIXELS = 17_000_000;
/** One bake per place the lamp aims; `satisfies` makes a new `LampTarget` a compile error here. */
const LAMP_TARGETS = Object.keys({ top: 0, bottom: 0, left: 0, right: 0, centre: 0 } satisfies Record<LampTarget, 0>).length;

/** False when the bake came out incomplete (no 2D context, or a felt lost mid-draw), which must not be cached. */
function bake(out: HTMLCanvasElement, stops: FeltStops, [tx, ty, reach]: Pool, sx: number, sy: number, dpr: number): boolean {
  const fit = Math.min(1, Math.sqrt(MAX_BAKED_PIXELS / (DESIGN.width * dpr * sx * DESIGN.height * dpr * sy)));
  const ax = dpr * sx * fit;
  const ay = dpr * sy * fit;
  out.width = Math.round(DESIGN.width * ax);
  out.height = Math.round(DESIGN.height * ay);
  const c = out.getContext("2d");
  if (!c) return false;
  const lx = tx;
  const ly = ty - LIGHT_ABOVE;
  const uniforms = { ...feltUniforms(stops, Math.min(ax, ay)), uLamp: [lx, ly], uFlare: 0, ...lightUniforms(reach) };
  const felt = drawFelt(out.width, out.height, uniforms, [ax, ay]);
  if (felt === undefined) return false;
  if (felt) {
    c.drawImage(felt, 0, 0);
    return true;
  }
  c.setTransform(ax, 0, 0, ay, 0, 0);
  const pool = c.createRadialGradient(lx, ly, 0, lx, ly, POOL_RADIUS);
  stops.forEach((s, i) => pool.addColorStop(i / (stops.length - 1), s));
  c.fillStyle = pool;
  c.fillRect(0, 0, DESIGN.width, DESIGN.height);
  return true;
}

type Baked = Map<string, HTMLCanvasElement>;

function bakeCached(out: HTMLCanvasElement, cache: Baked, stops: FeltStops, pool: Pool, sx: number, sy: number) {
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  const key = `${stops.join()}|${pool.join()}|${sx},${sy}|${dpr}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    out.width = hit.width;
    out.height = hit.height;
    out.getContext("2d")?.drawImage(hit, 0, 0);
    return;
  }
  if (!bake(out, stops, pool, sx, sy, dpr)) return;
  const copy = document.createElement("canvas");
  copy.width = out.width;
  copy.height = out.height;
  copy.getContext("2d")?.drawImage(out, 0, 0);
  const pixels = (cv: HTMLCanvasElement) => cv.width * cv.height;
  let held = pixels(copy);
  for (const cv of cache.values()) held += pixels(cv);
  for (const [oldest, cv] of cache) {
    if (cache.size < LAMP_TARGETS && held <= CACHED_PIXELS) break;
    cache.delete(oldest);
    held -= pixels(cv);
  }
  cache.set(key, copy);
}

export function FeltFallback({
  stops,
  pool,
  sx,
  sy,
}: {
  stops: FeltStops;
  pool: Pool;
  sx: number;
  sy: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const cache = useRef<Baked>(new Map());
  const [px, py, reach] = pool;
  useEffect(() => {
    if (ref.current) bakeCached(ref.current, cache.current, stops, [px, py, reach], sx, sy);
  }, [stops, px, py, reach, sx, sy]);
  return (
    <canvas
      ref={ref}
      data-testid="felt-fallback"
      style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%" }}
    />
  );
}
