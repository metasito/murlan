// The felt, the rail and the lamp on them (#1252 § The felt, § The rail): one Skia canvas for the
// whole table. On web it is only ever reached through `feltSkia.web.tsx`'s lazy boundary, once
// CanvasKit has loaded — `Skia` is bound to it when this module is evaluated.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ComponentType, type RefObject } from "react";
import { PixelRatio, Platform, StyleSheet, View } from "react-native";
import {
  AlphaType,
  BlendMode,
  BlurStyle,
  Canvas,
  ColorType,
  type CanvasRef,
  FilterMode,
  useCanvasRef,
  Group,
  Image,
  ImageShader,
  MipmapMode,
  PaintStyle,
  Picture,
  processUniforms,
  RadialGradient,
  Rect,
  RoundedRect,
  Shader,
  Skia,
  type SkCanvas,
  type SkColor,
  type SkImage,
  type SkMaskFilter,
  type SkPaint,
  type SkPicture,
  type SkRRect,
  type SkShader,
  type SkSurface,
  TileMode,
} from "@shopify/react-native-skia";
import { ReduceMotion, useAnimatedReaction, useDerivedValue, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import type { FeltStops } from "@/lib/cosmetics";
import { FeltDraws, useBenchHandle, useCanvasDraws } from "@/lib/diagnostics";
import { E2E_FAST } from "@/lib/e2eConfig";
import { useTraceSource } from "@/lib/e2eTrace";
import type { Pixels } from "@/lib/diagnostics/lampLegibility";
import { CardGlow, Colors, motionMs, withAlpha } from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { afterFrames } from "@/lib/motion";
import { DESIGN, LAMP_TARGETS, LIGHT_ABOVE, lightUniforms, SWAY, type Lamp, type LampNow, type Pool } from "./lampRig";
import { isRested, NOT_SHOWN, nextShown, type Shown } from "./restEnds";
import type { GlossTracks } from "./glossTrackStore";
import { useGreyLayer } from "./greyLayer";
import { CLOTH_SKSL, clothUniforms, flareShare, HAND_CLOTH_SKSL, HAND_LIT_SKSL, LIT_SKSL, opaquePlane, REST_SKSL, settledDraws, WEAVE_PLANES, WEAVE_SKSL, weaveUniforms, type ClothUniforms } from "./feltShader";
import { levelShade, paintRail, RAIL_BAND, RAIL_LIGHT, ringRect, ROOM } from "./rail";
import { cardOutline, glowOutlines, inFlight, inPath, shadowCardId, shadowFall, shadowKind, shadowRect, shadowShape, shadowPaint, shadowTransform, type ShadowPath } from "./cardShadows";
import { cellSize, EMPTY_SHELF, pack, placeSprite, spriteDensity, type Cell, type CellSize, type Placed, type Shelf } from "./shadowSprites";
import type { CardRects } from "./cardRects";
import type { CardTable } from "./useCardRects";
import { cardContacts, useCardShadowsOn } from "./feltReady";
import { DISPOSE_PATHS, disposeAfterReactions } from "./skiaDispose";
import { useDrawnImages, useTree } from "./drawnImages";
import { bakeSurface } from "./bakeSurface";
import { webDeps } from "@/lib/platform";

export interface FeltCanvasProps {
  /** The rig's own lamp, read to run when the rig writes; what the canvas draws is `now()`. */
  lamp: SharedValue<Lamp>;
  now: LampNow["now"];
  sx: number;
  sy: number;
  stops: FeltStops;
  /** Called once the canvas has drawn its first frame. */
  onReady?: () => void;
  cards: CardTable;
  /** `useLinkHold`'s grey: drawn here on iOS only, where the view filter is not. */
  grey?: SharedValue<number>;
  /** The rig's tracks, whose `ends` `Ends` writes as its `side`: web only, and `Ends` is drawn only with them. */
  tracks?: GlossTracks;
  /** The settled felt's second end, laid over this canvas (web only: `feltEndB.tsx`, reached only through `skiaCanvases.ts`, so no native import names it). */
  Ends?: ComponentType<EndsProps>;
}

export interface EndsProps {
  lamp: SharedValue<Lamp>;
  tracks: GlossTracks;
  /** 1 while the canvas still crosses its two ends itself, 0 once it has. */
  settle: SharedValue<number>;
  /** Moves when anything an end draws changes besides the sway. */
  content: SharedValue<number>;
  /** -1 draws end A of a rested lamp and 1 end B; 0 the lamp as it is. */
  side: SharedValue<number>;
  /** The element holding this canvas. */
  host: RefObject<unknown>;
  canvas: RefObject<CanvasRef | null>;
}

const CLOTH = Skia.RuntimeEffect.Make(CLOTH_SKSL);
const WEAVE = Skia.RuntimeEffect.Make(WEAVE_SKSL);
const LIT = Skia.RuntimeEffect.Make(LIT_SKSL);
const REST = Skia.RuntimeEffect.Make(REST_SKSL);
const HAND_LIT = Skia.RuntimeEffect.Make(HAND_LIT_SKSL);
const HAND_CLOTH = Skia.RuntimeEffect.Make(HAND_CLOTH_SKSL);
const NEAREST = { filter: FilterMode.Nearest, mipmap: MipmapMode.None };

// On Android `opaque` swaps the canvas for a SurfaceView; on iOS it needs the Skia patch.
const IOS = Platform.OS === "ios";

function ring(d: number): SkRRect {
  const r = ringRect(d);
  return { rect: { x: r.x, y: r.y, width: r.w, height: r.h }, rx: r.r, ry: r.r };
}

const OUTER = ring(0);
const FELT_EDGE = ring(RAIL_BAND);
const COAT = ring(RAIL_LIGHT.coatInset);

function countBuild(counter: "murlanShadowBuilds" | "murlanGlowBuilds") {
  "worklet";
  const e2e = globalThis as { murlanShadowBuilds?: number; murlanGlowBuilds?: number };
  e2e[counter] = (e2e[counter] ?? 0) + 1;
}

/** Each card whose shadow on `kinds` is placed anew since `built`, counted under `path|card`: the `path|members` key tests/e2e/helpers/cardContact.ts splits. */
function countCardBuilds(kinds: readonly ShadowPath[], all: CardRects, felt: CardTable["felt"], midX: number, built: Record<string, boolean>): Record<string, boolean> {
  "worklet";
  const e2e = globalThis as { murlanShadowClusterBuilds?: Record<string, number> };
  const builds = (e2e.murlanShadowClusterBuilds ??= {});
  const now: Record<string, boolean> = {};
  for (const kind of kinds) {
    for (const key of Object.keys(all)) {
      const r = shadowRect(all[key]);
      if (!inPath(kind, shadowKind(key, r)) || !cardOutline(r, felt, midX)) continue;
      const id = shadowCardId(kind, all, felt, midX, key);
      if (!built[id]) builds[`${kind}|${key}`] = (builds[`${kind}|${key}`] ?? 0) + 1;
      now[id] = true;
    }
    countBuild("murlanShadowBuilds");
  }
  return now;
}

/** A blur and colour a pass bakes its sprites in. */
interface Ink { paint: SkPaint; blur: SkMaskFilter; sigma: number }

function makeInk(color: string, sigma: number): Ink {
  const paint = Skia.Paint();
  const blur = Skia.MaskFilter.MakeBlur(BlurStyle.Normal, sigma, true);
  paint.setAntiAlias(true);
  paint.setColor(Skia.Color(color));
  paint.setMaskFilter(blur);
  return { paint, blur, sigma };
}

const disposeInks = (inks: readonly Ink[]) =>
  disposeAfterReactions(() => {
    for (const { paint, blur } of inks) {
      paint.dispose();
      blur.dispose();
    }
  });

/** A card's sprite, keyed by the ink it is baked in as well as its shape. */
interface Want { key: string; ink: number; at: Placed }

interface SpriteSheet { surface: SkSurface | null; image: SkImage | null; cells: Record<string, Cell>; shelf: Shelf; width: number; height: number }
const NO_SHEET: SpriteSheet = { surface: null, image: null, cells: {}, shelf: EMPTY_SHELF, width: 0, height: 0 };
// A sheet's side in points at its finest density: a few dozen card sprites before it starts over.
const SHEET_PT = 512;
const LINEAR = { filter: FilterMode.Linear, mipmap: MipmapMode.None };
const CLEAR = Float32Array.of(0, 0, 0, 0);

function want(key: string, ink: number, inks: readonly Ink[], at: Placed): Want {
  "worklet";
  return { key: `${ink}@${inks[ink].sigma}|${at.sprite.key}`, ink, at };
}

/** Every card on `kinds` its sprite and draw, in order. */
function shadowWants(kinds: readonly ShadowPath[], inks: readonly Ink[], all: CardRects, felt: CardTable["felt"], midX: number): Want[] {
  "worklet";
  const wanted: Want[] = [];
  for (let ink = 0; ink < kinds.length; ink++) {
    for (const key of Object.keys(all)) {
      const r = shadowRect(all[key]);
      const outline = inPath(kinds[ink], shadowKind(key, r)) ? cardOutline(r, felt, midX) : null;
      if (outline) wanted.push(want(key, ink, inks, placeSprite(outline, inFlight(key))));
    }
  }
  return wanted;
}

/** `sheet` with a blurred cell for every sprite `wanted` names; where they do not fit, a fresh sheet holding `wanted` alone. */
function stocked(sheet: SpriteSheet, wanted: readonly Want[], inks: readonly Ink[], dpr: number): SpriteSheet {
  "worklet";
  const size = (w: Want) => cellSize(w.key, w.at.sprite, inks[w.ink].sigma, spriteDensity(inks[w.ink].sigma, dpr));
  const missing: CellSize[] = [];
  for (const w of wanted) if (!sheet.cells[w.key]) missing.push(size(w));
  if (missing.length === 0) return sheet;
  const added = sheet.surface ? pack(missing, sheet.shelf, sheet.width, sheet.height) : null;
  let next: SpriteSheet;
  if (sheet.surface && added) {
    next = { ...sheet, cells: { ...sheet.cells, ...added.cells }, shelf: added.shelf };
  } else {
    const all: CellSize[] = [];
    let width = 0;
    for (const ink of inks) width = Math.max(width, Math.ceil(SHEET_PT * spriteDensity(ink.sigma, dpr)));
    for (const w of wanted) {
      const s = size(w);
      all.push(s);
      width = Math.max(width, s.w);
    }
    let height = width;
    let packed = pack(all, EMPTY_SHELF, width, height);
    while (!packed) {
      height *= 2;
      packed = pack(all, EMPTY_SHELF, width, height);
    }
    const surface = Skia.Surface.Make(width, height);
    if (!surface) return sheet;
    surface.getCanvas().clear(CLEAR);
    next = { surface, image: null, cells: packed.cells, shelf: packed.shelf, width, height };
  }
  const canvas = next.surface!.getCanvas();
  const drawn: Record<string, boolean> = {};
  for (const w of wanted) {
    if (drawn[w.key] || (next.surface === sheet.surface && sheet.cells[w.key])) continue;
    drawn[w.key] = true;
    const cell = next.cells[w.key];
    const { sprite } = w.at;
    canvas.save();
    canvas.translate(cell.x + cell.w / 2, cell.y + cell.h / 2);
    canvas.scale(cell.density, cell.density);
    canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(-sprite.w / 2, -sprite.h / 2, sprite.w, sprite.h), sprite.k, sprite.k), inks[w.ink].paint);
    canvas.restore();
  }
  return { ...next, image: next.surface!.makeImageSnapshot() };
}

/** What `now` no longer holds of `last`. */
function dropSheet(last: SpriteSheet, now: SpriteSheet) {
  "worklet";
  if (last.image && last.image !== now.image) last.image.dispose();
  if (last.surface && last.surface !== now.surface) last.surface.dispose();
}

/** Every card in `wanted` drawn from `sheet` in one call, each in `colors`' alpha where given. */
function drawSprites(canvas: SkCanvas, sheet: SpriteSheet, wanted: readonly Want[], paint: SkPaint, colors?: SkColor[]) {
  "worklet";
  if (!sheet.image || wanted.length === 0) return;
  const sprites = [];
  const transforms = [];
  for (const w of wanted) {
    const cell = sheet.cells[w.key];
    sprites.push(Skia.XYWHRect(cell.x, cell.y, cell.w, cell.h));
    transforms.push(Skia.RSXformFromRadians(w.at.scale / cell.density, w.at.t, w.at.x, w.at.y, cell.w / 2, cell.h / 2));
  }
  canvas.drawAtlas(sheet.image, sprites, transforms, paint, BlendMode.Modulate, colors, LINEAR);
}

/** Each moves on when the outline of a card in its paths does, and not when only its lift or glow does. */
function useShadowShapes(contacts: readonly ShadowPath[], rects: SharedValue<CardRects>): { cast: SharedValue<number>; contact: SharedValue<number> } {
  const cast = useSharedValue(0);
  const contact = useSharedValue(0);
  const last = useSharedValue({ cast: "", contact: "" });
  useAnimatedReaction(
    () => rects.value,
    (all) => {
      const castKeys: string[] = [];
      const contactKeys: string[] = [];
      for (const key of Object.keys(all)) {
        const kind = shadowKind(key, all[key]);
        if (inPath("cast", kind)) castKeys.push(key);
        if (contacts.some((path) => inPath(path, kind))) contactKeys.push(key);
      }
      const shapes = { cast: shadowShape(all, castKeys), contact: shadowShape(all, contactKeys) };
      if (shapes.cast !== last.value.cast) cast.value += 1;
      if (shapes.contact !== last.value.contact) contact.value += 1;
      last.value = shapes;
    }
  );
  return { cast, contact };
}

const CAST: readonly ShadowPath[] = ["cast"];

/** What a pass records its picture with. */
function useRecorder() {
  const recorder = useMemo(() => Skia.PictureRecorder(), []);
  const plain = useMemo(() => Skia.Paint(), []);
  const empty = useMemo(() => {
    recorder.beginRecording();
    return recorder.finishRecordingAsPicture();
  }, [recorder]);
  return { recorder, plain, empty };
}

/** A pass's picture, its sprite sheet and what it records with, freed. */
function freePass({ recorder, plain, empty }: ReturnType<typeof useRecorder>, drawn: SharedValue<SkPicture>, sheet: SharedValue<SpriteSheet>) {
  disposeAfterReactions(() => {
    if (drawn.value !== empty) drawn.value.dispose();
    dropSheet(sheet.value, NO_SHEET);
    empty.dispose();
    plain.dispose();
    recorder.dispose();
  });
}

function useShadowPicture(kinds: readonly ShadowPath[], shape: SharedValue<number>, rects: SharedValue<CardRects>, felt: CardTable["felt"], midX: number, dpr: number): SharedValue<SkPicture> {
  const { recorder, plain, empty } = useRecorder();
  const drawn = useSharedValue<SkPicture>(empty);
  const sheet = useSharedValue<SpriteSheet>(NO_SHEET);
  const inks = useMemo(
    () =>
      kinds.map((kind) => {
        const { sigma, alpha } = shadowPaint(kind, felt.s);
        return makeInk(withAlpha(Colors.shadow, alpha), sigma);
      }),
    [kinds, felt.s]
  );
  useEffect(() => () => disposeInks(inks), [inks]);
  const built = useSharedValue<Record<string, boolean>>({});
  const e2e = E2E_FAST;
  // A reaction, not a derived value: a mapper takes every shared value in its closure as an input, and one writing `drawn` re-ran each frame.
  // `rects` is read in the handler, outside the inputs, so a glow-only change builds nothing.
  useAnimatedReaction(
    () => shape.value,
    () => {
      const all = rects.value;
      const wanted = shadowWants(kinds, inks, all, felt, midX);
      if (drawn.value === empty && wanted.length === 0) return;
      if (e2e) built.value = countCardBuilds(kinds, all, felt, midX, built.value);
      const last = { picture: drawn.value, sheet: sheet.value };
      sheet.value = stocked(last.sheet, wanted, inks, dpr);
      const canvas = recorder.beginRecording();
      drawSprites(canvas, sheet.value, wanted, plain);
      drawn.value = recorder.finishRecordingAsPicture();
      if (!DISPOSE_PATHS) return;
      if (last.picture !== empty) last.picture.dispose();
      dropSheet(last.sheet, sheet.value);
    },
    webDeps([recorder, plain, inks, kinds, rects, felt, midX, dpr, empty, sheet, built, e2e])
  );
  useEffect(() => () => freePass({ recorder, plain, empty }, drawn, sheet), [recorder, plain, empty, drawn, sheet]);
  return drawn;
}

/** Each glowing card's sprite, and its strength as the colour its sprite is modulated by. */
function glowWants(inks: readonly Ink[], all: CardRects, felt: CardTable["felt"], midX: number): { wanted: Want[]; colors: SkColor[] } {
  "worklet";
  const wanted: Want[] = [];
  const colors: SkColor[] = [];
  for (const { key, outline, alpha } of glowOutlines(all, felt, midX)) {
    wanted.push(want(key, 0, inks, placeSprite(outline, inFlight(key))));
    colors.push(Float32Array.of(1, 1, 1, alpha));
  }
  return { wanted, colors };
}

function useGlow(rects: SharedValue<CardRects>, felt: CardTable["felt"], midX: number, dpr: number): SharedValue<SkPicture> {
  const { recorder, plain, empty } = useRecorder();
  const drawn = useSharedValue<SkPicture>(empty);
  const sheet = useSharedValue<SpriteSheet>(NO_SHEET);
  const inks = useMemo(() => [makeInk(CardGlow.color, (CardGlow.blur / 2) * felt.s)], [felt.s]);
  useEffect(() => () => disposeInks(inks), [inks]);
  const lit = useSharedValue(false);
  const e2e = E2E_FAST;
  useAnimatedReaction(
    () => rects.value,
    (all) => {
      const any = Object.keys(all).some((k) => all[k].glow > 0);
      if (!any && !lit.value) return;
      lit.value = any;
      const last = { picture: drawn.value, sheet: sheet.value };
      if (!any) {
        drawn.value = empty;
        if (e2e) countBuild("murlanGlowBuilds");
        if (DISPOSE_PATHS && last.picture !== empty) last.picture.dispose();
        return;
      }
      const { wanted, colors } = glowWants(inks, all, felt, midX);
      sheet.value = stocked(last.sheet, wanted, inks, dpr);
      const canvas = recorder.beginRecording();
      drawSprites(canvas, sheet.value, wanted, plain, colors);
      drawn.value = recorder.finishRecordingAsPicture();
      if (e2e) countBuild("murlanGlowBuilds");
      if (!DISPOSE_PATHS) return;
      if (last.picture !== empty) last.picture.dispose();
      dropSheet(last.sheet, sheet.value);
    },
    webDeps([recorder, plain, inks, empty, felt, midX, dpr, sheet, e2e])
  );
  useEffect(() => () => freePass({ recorder, plain, empty }, drawn, sheet), [recorder, plain, empty, drawn, sheet]);
  return drawn;
}

/** Each of `frames` drawn in turn on `surface`, at `gx` × `gy` device pixels a design point, and copied off it; `null` where the surface could not be made. */
function bake(surface: SkSurface | null, gx: number, gy: number, frames: ((canvas: SkCanvas) => void)[]): (SkImage | null)[] | null {
  if (!surface) return null;
  const canvas = surface.getCanvas();
  canvas.scale(gx, gy);
  const images = frames.map((frame) => {
    frame(canvas);
    surface.flush();
    const snapshot = surface.makeImageSnapshot();
    // A snapshot is a texture of this surface's context: the table's own canvas cannot draw it on web, and on iOS it reads black once the surface is disposed below. Copy it to the CPU while the surface is alive.
    const image = snapshot.makeNonTextureImage();
    snapshot.dispose();
    return image;
  });
  surface.dispose();
  return images;
}

// On web every bake draws on one WebGL context of its own, apart from the table's, and is read back with a GPU stall.
const offscreen = (gx: number, gy: number) => bakeSurface(Math.round(DESIGN.width * gx), Math.round(DESIGN.height * gy));

const fill = (shader: SkShader) => (canvas: SkCanvas) => {
  const paint = Skia.Paint();
  paint.setShader(shader);
  canvas.drawRect(Skia.XYWHRect(0, 0, DESIGN.width, DESIGN.height), paint);
  paint.dispose();
};

function bakeRail(k: number): SkImage | null {
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setStyle(PaintStyle.Stroke);
  const rail = (canvas: SkCanvas) =>
    paintRail({
      ring(d, width, colour, dash) {
        const dashes = dash ? Skia.PathEffect.MakeDash(dash.intervals, dash.phase) : null;
        paint.setStrokeWidth(width);
        paint.setColor(Skia.Color(colour));
        paint.setPathEffect(dashes);
        canvas.drawRRect(ring(d), paint);
        dashes?.dispose();
      },
    });
  const [image] = bake(Skia.Surface.Make(Math.round(DESIGN.width * k), Math.round(DESIGN.height * k)), k, k, [rail]) ?? [null];
  paint.dispose();
  return image;
}

/** False only when the readback proves `image` blank at the felt's centre; a build that cannot read pixels back keeps its bake. */
function drewAtCentre(image: SkImage, gx: number, gy: number, drew: (rgba: Uint8Array) => boolean): boolean {
  const x = Math.min(image.width() - 1, Math.round((DESIGN.width / 2) * gx));
  const y = Math.min(image.height() - 1, Math.round((DESIGN.height / 2) * gy));
  const px = image.readPixels(x, y, { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  return !(px instanceof Uint8Array) || drew(px);
}

const litCloth = (px: Uint8Array) => px[3] > 0 && px[0] + px[1] + px[2] > 24;

/** The weave's planes at `gx` × `gy` device pixels a point, the ones the canvas fills; `null` where no offscreen surface can be made or a plane came out blank. */
function bakeWeave(k: number, gx: number, gy: number): SkImage[] | null {
  if (!WEAVE || !LIT) return null;
  const shaders = Array.from({ length: WEAVE_PLANES }, (_, plane) => WEAVE.makeShader(processUniforms(WEAVE, weaveUniforms(k, plane))));
  const images = bake(offscreen(gx, gy), gx, gy, shaders.map(fill)) ?? [];
  shaders.forEach((shader) => shader.dispose());
  const planes = images.filter((image) => image !== null);
  if (planes.length === WEAVE_PLANES && planes.every((plane) => drewAtCentre(plane, gx, gy, opaquePlane))) return planes;
  planes.forEach((plane) => plane.dispose());
  return null;
}

/** Where the lamp has come to rest, as a key: its glide spent, whatever its sway or flare. `""` while it still moves. */
function settledAim(s: Lamp): string {
  "worklet";
  const near = Math.abs(s.x - s.tx) < 3 && Math.abs(s.y - s.ty) < 3 && Math.abs(s.r - s.tr) < 0.02;
  return near ? `${s.tx},${s.ty},${s.tr}` : "";
}

const CLOTH_ENDS = [-SWAY, SWAY] as const;
const CACHED_TARGETS = LAMP_TARGETS.length;
const CACHED_CLOTHS = CACHED_TARGETS * CLOTH_ENDS.length;

/** The cloth with the lamp `lean` points off its target, unflared, on the canvas's own device pixels: lit from the planes, or in one pass where there are none. */
function bakeSettled(aim: Pool, base: ClothUniforms, planes: SkImage[] | null, gx: number, gy: number, lean: number): SkImage | null {
  const effect = planes ? LIT : CLOTH;
  if (!effect) return null;
  const [tx, ty, reach] = aim;
  const uniforms = processUniforms(effect, { ...base, uLamp: [tx + lean, ty - LIGHT_ABOVE], uFlare: 0, ...lightUniforms(reach) });
  const texel = Skia.Matrix();
  texel.scale(1 / gx, 1 / gy);
  const children = (planes ?? []).map((plane) => plane.makeShaderOptions(TileMode.Clamp, TileMode.Clamp, FilterMode.Nearest, MipmapMode.None, texel));
  const shader = planes ? effect.makeShaderWithChildren(uniforms, children) : effect.makeShader(uniforms);
  const [image] = bake(offscreen(gx, gy), gx, gy, [fill(shader)]) ?? [null];
  shader.dispose();
  children.forEach((child) => child.dispose());
  texel.dispose();
  if (!image || drewAtCentre(image, gx, gy, litCloth)) return image;
  image.dispose();
  return null;
}

/** The most recently used cloths, so a lamp that returns to a target it has lit already redraws nothing. */
class ClothCache {
  private images = new Map<string, SkImage>();
  private readonly free: (image: SkImage) => void;

  constructor(free: (image: SkImage) => void) {
    this.free = free;
  }

  get(key: string, bake: () => SkImage | null): SkImage | null {
    const hit = this.images.get(key) ?? bake();
    this.images.delete(key);
    if (!hit) return null;
    this.images.set(key, hit);
    for (const [oldest, image] of this.images) {
      if (this.images.size <= CACHED_CLOTHS) break;
      this.images.delete(oldest);
      this.free(image);
    }
    return hit;
  }

  dispose() {
    const all = [...this.images.values()];
    for (const key of [...this.images.keys()]) this.images.delete(key);
    all.forEach(this.free);
  }
}

/** What the felt bakes for one size of window: the weave, and the cloths lit from it. */
interface Weave {
  planes: SkImage[] | null;
  cloths: ClothCache;
}

/** The cloth lit with the lamp `lean` points off the target `aim` names, from the weave's cache or baked into it. */
function endCloth(weave: Weave, aim: string, stops: FeltStops, base: ClothUniforms, gx: number, gy: number, lean: number): SkImage | null {
  const target = aim.split(",").map(Number) as unknown as Pool;
  return weave.cloths.get(`${aim}|${stops.join()}|${lean}`, () => bakeSettled(target, base, weave.planes, gx, gy, lean));
}

/** How long a window has to hold one size before the felt bakes for it. A one-off: a debounce on the bake, not a motion the player sees. */
const SIZE_SETTLES_MS = 200;

/**
 * What `make` makes, owned from the commit that adopts it until another replaces it or the felt
 * unmounts. A new `make` is called once its window has held still `SIZE_SETTLES_MS`; until then
 * `held` is the last one's, and `current` false.
 */
function useOwned<T>(make: () => T, drop: (value: T) => void): { held: T | null; current: boolean } {
  const [owned, setOwned] = useState<{ make: () => T; value: T } | null>(null);
  const unadopted = useRef<{ value: T } | null>(null);
  useEffect(() => {
    if (owned?.make === make) return;
    const id = setTimeout(
      () => {
        const value = make();
        unadopted.current = { value };
        setOwned({ make, value });
      },
      owned ? SIZE_SETTLES_MS : 0
    );
    return () => clearTimeout(id);
  }, [make, owned]);
  useEffect(() => {
    if (!owned) return;
    if (unadopted.current?.value === owned.value) unadopted.current = null;
    return () => drop(owned.value);
  }, [owned, drop]);
  // A bake made after the last commit, when the felt unmounts before adopting it.
  useEffect(
    () => () => {
      const left = unadopted.current;
      if (left) drop(left.value);
    },
    [unadopted, drop]
  );
  return { held: owned?.value ?? null, current: owned?.make === make };
}

async function snapshotPixels(canvas: CanvasRef | null): Promise<Pixels | null> {
  const image = await canvas?.makeImageSnapshotAsync();
  if (!image) return null;
  const width = image.width();
  const height = image.height();
  const data = image.readPixels(0, 0, { width, height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  image.dispose();
  return data instanceof Uint8Array ? { width, height, data } : null;
}

const OLD = typeof localStorage !== "undefined" && localStorage.getItem("tbl") === "old";
function useStage(): SkImage | null {
  const [stage, setStage] = useState<SkImage | null>(null);
  useEffect(() => {
    let name = "inside";
    try {
      name = localStorage.getItem("tbl") ?? name;
    } catch {}
    if (name === "old") return;
    void Skia.Data.fromURI(`/tbl/${name}.webp`).then((data) => setStage(Skia.Image.MakeImageFromEncoded(data)));
  }, []);
  return stage;
}

export function FeltCanvas({ lamp, now, sx, sy, stops, onReady, cards, grey, tracks, Ends: given }: FeltCanvasProps) {
  const withEnds = useMemo(() => (tracks && given ? { Ends: given, tracks } : null), [tracks, given]);
  const greyLayer = useGreyLayer(grey);
  const canvas = useCanvasRef();
  const snapshot = useCallback(() => snapshotPixels(canvas.current), [canvas]);
  useBenchHandle("feltSnapshot", snapshot);
  const [opaque, setOpaque] = useState(IOS);
  const flipOpaque = useCallback((on: boolean) => setOpaque(IOS && on), []);
  useBenchHandle("feltOpaque", flipOpaque);
  const dpr = PixelRatio.get();
  const k = dpr * Math.min(sx, sy);
  useTraceSource("feltK", useCallback(() => k, [k]));
  const gx = dpr * sx;
  const gy = dpr * sy;
  const images = useDrawnImages();
  const { free } = images;
  const stage = useStage();
  const rail = useMemo(() => bakeRail(k), [k]);
  useEffect(() => () => void (rail && free(rail)), [rail, free]);
  const makeWeave = useCallback((): Weave => ({ planes: bakeWeave(k, gx, gy), cloths: new ClothCache(free) }), [k, gx, gy, free]);
  const freeWeave = useCallback(
    ({ planes, cloths }: Weave) => {
      planes?.forEach(free);
      cloths.dispose();
    },
    [free]
  );
  const owned = useOwned(makeWeave, freeWeave);
  const weave = owned.current ? owned.held : null;
  const planes = weave?.planes ?? null;
  const texel = useMemo(() => [{ scaleX: 1 / gx }, { scaleY: 1 / gy }], [gx, gy]);
  const base = useMemo(() => clothUniforms(stops, k), [stops, k]);

  const [aim, setAim] = useState("");
  // 1 is the lit cloth, 0 a settled lamp's cross; the reaction lights the felt the frame the lamp moves on, before React drops the cross.
  const settle = useSharedValue(1);
  useAnimatedReaction(
    () => settledAim(lamp.value),
    (now, before) => {
      if (now === before) return;
      settle.set(1);
      scheduleOnRN(setAim, now);
    }
  );
  const [target, setTarget] = useState("");
  useAnimatedReaction(
    () => `${lamp.value.tx},${lamp.value.ty},${lamp.value.tr}`,
    (now, before) => {
      if (now !== before) scheduleOnRN(setTarget, now);
    }
  );
  const rest = useMemo(() => {
    if (!aim || !weave) return null;
    const [left, right] = CLOTH_ENDS.map((lean) => endCloth(weave, aim, stops, base, gx, gy, lean));
    return left && right ? { aim, left, right } : null;
  }, [weave, aim, gx, gy, stops, base]);
  // The ends of the lamp's next target, one a frame while it glides there, so settling bakes nothing.
  useEffect(() => {
    if (!weave || !target) return;
    const cancels = CLOTH_ENDS.map((lean, i) => afterFrames(i + 1, () => endCloth(weave, target, stops, base, gx, gy, lean)));
    return () => cancels.forEach((cancel) => cancel());
  }, [weave, target, gx, gy, stops, base]);
  const tree = useMemo(() => [rail, ...(planes ?? []), rest?.left, rest?.right].filter((image) => !!image), [rail, planes, rest]);
  const committed = useTree(images, tree);
  const reduceMotion = usePrefersReducedMotion();
  useEffect(() => {
    if (!rest) return void settle.set(1);
    const settled = rest.aim;
    const ms = motionMs("shift", reduceMotion);
    scheduleOnUI(() => {
      "worklet";
      if (settledAim(lamp.value) === settled) settle.set(ms ? withTiming(0, { duration: ms, reduceMotion: ReduceMotion.Never }) : 0);
    });
  }, [rest, lamp, settle, reduceMotion]);

  const content = useSharedValue(0);
  const host = useRef<ComponentRef<typeof View>>(null);
  const ownSide = useSharedValue(0);
  const side = tracks?.ends ?? ownSide;
  useLayoutEffect(() => {
    side.set(0);
    return () => side.set(0);
  }, [side]);
  const held = useSharedValue<Shown>(NOT_SHOWN);
  // `lamp.value` subscribes the view to the rig's writes; a held rig writes none, and an end that leaves draws the lamp carried on, not where it was held.
  const view = useDerivedValue(() => {
    const next = nextShown(held.value, lamp.value && now(), side.value);
    if (FeltDraws) {
      const s = now();
      FeltDraws.frames.value += 1;
      if (isRested(s)) FeltDraws.rested.value += 1;
    }
    if (next !== held.value) held.value = next;
    return next;
  });
  const uniforms = useDerivedValue(() => ({
    ...base,
    uLamp: [view.value.lx, view.value.ly],
    uFlare: view.value.f,
    ...lightUniforms(view.value.r),
  }));
  const lean = useDerivedValue(() => ({ uLean: view.value.lean }));
  const weight = useDerivedValue(() => Math.max(settle.value, flareShare(view.value.f)));
  const draws = useDerivedValue(() => settledDraws(weight.value));
  const cross = useDerivedValue(() => draws.value.cross);
  const hand = useDerivedValue(() => draws.value.hand);
  const handing = useDerivedValue(() => ({ ...uniforms.value, ...lean.value, uW: weight.value }));
  const light = useDerivedValue(() => ({ x: view.value.lx, y: view.value.ly }));
  const soft = useDerivedValue(() => RAIL_LIGHT.soft(view.value.f));
  const coat = useDerivedValue(() => RAIL_LIGHT.coat(view.value.f));
  const shade = useDerivedValue(() => levelShade(view.value.level));

  const { rects, felt } = cards;
  const contactPaths = useMemo(() => cardContacts().felt, []);
  const shapes = useShadowShapes(contactPaths, rects);
  const cast = useShadowPicture(CAST, shapes.cast, rects, felt, cards.hand.x, dpr);
  const contacts = useShadowPicture(contactPaths, shapes.contact, rects, felt, cards.hand.x, dpr);
  const glow = useGlow(rects, felt, cards.hand.x, dpr);
  const pile = { x: cards.pile.x / sx, y: cards.pile.y / sy };
  const fall = useDerivedValue(() => shadowTransform(shadowFall("cast", pile, { x: view.value.lx, y: view.value.ly }), felt));
  const contact = shadowTransform(shadowFall("fan", pile, pile), felt);
  const flat = shadowTransform({ x: 0, y: 0 }, felt);
  // State, not a group's opacity: a picture is drawn without the group's paint.
  const shadows = useCardShadowsOn();
  const [glows, setGlows] = useState(true);
  useEffect(() => {
    if (!E2E_FAST) return;
    const e2e = globalThis as { murlanCardGlow?: (on: boolean) => void };
    e2e.murlanCardGlow = setGlows;
    return () => {
      delete e2e.murlanCardGlow;
    };
  }, []);

  useAnimatedReaction(
    () => [cast.value, contacts.value, glow.value],
    () => {
      content.value += 1;
    }
  );
  useEffect(() => {
    content.set(content.get() + 1);
  }, [content, stage, rail, rest, shadows, glows, stops, sx, sy, pile.x, pile.y]);

  useEffect(() => {
    if (!onReady) return;
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(onReady);
    });
    return () => cancelAnimationFrame(id);
  }, [onReady]);

  useCanvasDraws([uniforms, lean, cross, hand, handing, light, soft, coat, shade, fall, glow, cast, contacts]);
  const { width, height } = DESIGN;
  const drawn = (
    <Canvas ref={canvas} opaque={opaque} style={StyleSheet.absoluteFill} testID="felt-skia" pointerEvents="none">
      <Group transform={[{ scaleX: sx }, { scaleY: sy }]} layer={greyLayer}>
        <Rect x={0} y={0} width={width} height={height} color={ROOM} />
        {stage ? (<>
        <Image image={stage} fit="fill" x={0} y={0} width={width} height={height} />
        <Rect x={0} y={0} width={width} height={height} blendMode="multiply">
          <RadialGradient c={light} r={560} colors={["#FFFFFF", "#E6E6EA", "#8E8E98"]} positions={[0, 0.42, 1]} />
        </Rect>
        </>) : OLD ? (<>
        {rail && <Image image={rail} fit="fill" x={0} y={0} width={width} height={height} />}
        <Group clip={OUTER}>
          <Group clip={FELT_EDGE} invertClip>
            <Rect x={0} y={0} width={width} height={height} blendMode="softLight">
              <RadialGradient c={light} r={RAIL_LIGHT.softRadius} colors={soft} positions={RAIL_LIGHT.softStops} />
            </Rect>
          </Group>
        </Group>
        <RoundedRect rect={COAT} style="stroke" strokeWidth={RAIL_LIGHT.coatWidth}>
          <RadialGradient c={light} r={RAIL_LIGHT.coatRadius} colors={coat} />
        </RoundedRect>
        {rest && REST && (
          <Rect x={0} y={0} width={width} height={height} opacity={cross}>
            <Shader source={REST} uniforms={lean}>
              {[rest.left, rest.right].map((image, i) => (
                <ImageShader key={i} image={image} fit="none" tx="clamp" ty="clamp" sampling={NEAREST} transform={texel} />
              ))}
            </Shader>
          </Rect>
        )}
        {rest && planes && HAND_LIT ? (
          <Rect x={0} y={0} width={width} height={height} opacity={hand}>
            <Shader source={HAND_LIT} uniforms={handing}>
              {[...planes, rest.left, rest.right].map((image, i) => (
                <ImageShader key={i} image={image} fit="none" tx="clamp" ty="clamp" sampling={NEAREST} transform={texel} />
              ))}
            </Shader>
          </Rect>
        ) : rest && HAND_CLOTH ? (
          <Rect x={0} y={0} width={width} height={height} opacity={hand}>
            <Shader source={HAND_CLOTH} uniforms={handing}>
              {[rest.left, rest.right].map((image, i) => (
                <ImageShader key={i} image={image} fit="none" tx="clamp" ty="clamp" sampling={NEAREST} transform={texel} />
              ))}
            </Shader>
          </Rect>
        ) : planes && LIT ? (
          <Rect x={0} y={0} width={width} height={height}>
            <Shader source={LIT} uniforms={uniforms}>
              {planes.map((plane, i) => (
                <ImageShader key={i} image={plane} fit="none" tx="clamp" ty="clamp" sampling={NEAREST} transform={texel} />
              ))}
            </Shader>
          </Rect>
        ) : (
          CLOTH && (
            <Rect x={0} y={0} width={width} height={height}>
              <Shader source={CLOTH} uniforms={uniforms} />
            </Rect>
          )
        )}
        </>) : null}
        {glows && (
          <Group transform={flat}>
            <Picture picture={glow} />
          </Group>
        )}
        {shadows && (
          <>
            <Group transform={fall}>
              <Picture picture={cast} />
            </Group>
            <Group transform={contact}>
              <Picture picture={contacts} />
            </Group>
          </>
        )}
        <Rect x={0} y={0} width={width} height={height} color="black" opacity={shade} />
      </Group>
      {committed}
    </Canvas>
  );
  if (!withEnds) return drawn;
  const { Ends } = withEnds;
  return (
    <>
      <View ref={host} style={StyleSheet.absoluteFill} pointerEvents="none">
        {drawn}
      </View>
      <Ends lamp={lamp} tracks={withEnds.tracks} settle={settle} content={content} side={side} host={host} canvas={canvas} />
    </>
  );
}
