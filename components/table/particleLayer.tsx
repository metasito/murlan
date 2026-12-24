// The native effects layer: one Skia <Atlas> for the particles and two circles for each of a bomb's rings, stepped on the
// UI thread in one frame callback that is released while nothing flies. The web's is `particleLayer.web.tsx`.
import { useCallback, useImperativeHandle, useState } from "react";
import { StyleSheet } from "react-native";
import {
  Atlas,
  BlurStyle,
  Canvas,
  Circle,
  Group,
  PaintStyle,
  rect,
  rrect,
  Skia,
  StrokeCap,
  TileMode,
  useColorBuffer,
  useRectBuffer,
  useRSXformBuffer,
  type SkImage,
} from "@shopify/react-native-skia";
import { useDerivedValue, useSharedValue, type FrameInfo, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { traceOnset, useTraceSource } from "@/lib/e2eTrace";
import { useDuring } from "@/lib/motion";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { isBombTier } from "@/components/impact";
import { RingLook } from "@/lib/theme";
import { burstIdle, createBurstScene, landInto, stepBurst, throwInto, type BurstScene } from "./burstScene";
import { landedOf, type EffectsProps } from "./effects";
import { PARTICLE_BUDGET } from "./particles";
import { CELLS, D, DRAW_STRIDE, ENAMEL, HALO, pieceFaces, SHEET, SPARK_LEN } from "./particleSprites";
import { useLandingReaction } from "./useLandingReaction";

function bakeSheet(): SkImage | null {
  const surface = Skia.Surface.Make(SHEET.width, SHEET.height);
  if (!surface) return null;
  const canvas = surface.getCanvas();
  const white = Skia.Color("white");
  const clear = Skia.Color("rgba(255,255,255,0)");
  for (const cell of CELLS) {
    const x = cell.x + cell.cx;
    const y = cell.y + cell.cy;
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setColor(white);
    const path = cell.path && Skia.Path.MakeFromSVGString(cell.path);
    if (path) {
      const side = Skia.Paint();
      side.setAntiAlias(true);
      paint.setShader(Skia.Shader.MakeLinearGradient({ x: 0, y: -cell.r }, { x: 0, y: cell.r }, ENAMEL.map(([, grey]) => Skia.Color(grey)), ENAMEL.map(([at]) => at), TileMode.Clamp));
      pieceFaces(cell.r).forEach(({ across, layers }, f) => {
        for (const { dx, dy, grey } of layers) {
          canvas.save();
          canvas.translate(x + dx, y + f * cell.h + dy);
          canvas.scale(across, 1);
          if (grey) side.setColor(Skia.Color(grey));
          canvas.drawPath(path, grey ? side : paint);
          canvas.restore();
        }
      });
    } else if (cell.shape === "spark") {
      paint.setStyle(PaintStyle.Stroke);
      paint.setStrokeWidth(2 * cell.r);
      paint.setStrokeCap(StrokeCap.Round);
      canvas.drawLine(x, y, x + SPARK_LEN, y, paint);
    } else if (cell.shape === "soft") {
      paint.setShader(Skia.Shader.MakeRadialGradient({ x, y }, cell.r, [white, Skia.Color("rgba(255,255,255,0.45)"), clear], [0, 0.5, 1], TileMode.Clamp));
      canvas.drawCircle(x, y, cell.r, paint);
    } else {
      if (cell.shape === "ember") {
        const halo = Skia.Paint();
        halo.setColor(white);
        halo.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, (cell.r * HALO) / 2.5, false));
        canvas.drawCircle(x, y, cell.r, halo);
      }
      canvas.drawCircle(x, y, cell.r, paint);
    }
  }
  return surface.makeImageSnapshot();
}

function stepper(scene: SharedValue<BurstScene>, reach: SharedValue<number>) {
  return (frame: FrameInfo): boolean => {
    "worklet";
    const v = scene.value;
    stepBurst(v, frame.timeSincePreviousFrame ?? 0, reach.value);
    scene.modify(undefined, true);
    return !burstIdle(v);
  };
}

function RingLine({ scene, i, off, width, col }: { scene: SharedValue<BurstScene>; i: number; off: number; width: number; col: string }) {
  const c = useDerivedValue(() => ({ x: scene.value.x, y: scene.value.y }));
  const r = useDerivedValue(() => Math.max(0, scene.value.rings[i].r + off));
  const opacity = useDerivedValue(() => scene.value.rings[i].opacity);
  return <Circle c={c} r={r} opacity={opacity} color={col} style="stroke" strokeWidth={width} />;
}

export function ParticleLayer({ ref, cloth, scale, dust, landing, layer }: EffectsProps) {
  const [sheet] = useState(bakeSheet);
  const [initial] = useState(createBurstScene);
  const scene = useSharedValue(initial);
  const reach = useDerivedValue(() => cloth.w);
  const reduced = usePrefersReducedMotion();
  // The compiler drops a `useCallback` around a worklet.
  const [onFrame] = useState(() => stepper(scene, reach));
  const wake = useDuring(onFrame);
  useLandingReaction(landing, (l) => {
    "worklet";
    if (reduced || l.catchUp) return;
    const landed = landedOf(l, scale);
    scene.modify((v) => {
      "worklet";
      landInto(v, landed, dust, scale, Math.random);
      return v;
    }, true);
    wake();
    if (isBombTier(l.tier)) scheduleOnRN(traceOnset, "moment", "bombFx");
  });

  useTraceSource("live", useCallback(() => scene.value.s.live, [scene]));
  useTraceSource("dropped", useCallback(() => scene.value.s.dropped, [scene]));

  useImperativeHandle(ref, () => ({
    emit(spawns) {
      if (reduced) return;
      scene.modify((v) => {
        "worklet";
        throwInto(v, spawns);
        return v;
      }, true);
      wake();
    },
  }), [scene, reduced, wake]);

  const sprites = useRectBuffer(PARTICLE_BUDGET, (r, i) => {
    "worklet";
    const { s, d } = scene.value;
    const o = i * DRAW_STRIDE;
    if (i < s.live) r.setXYWH(d[o + D.x], d[o + D.y], d[o + D.w], d[o + D.h]);
    else r.setXYWH(0, 0, 0, 0);
  });
  const transforms = useRSXformBuffer(PARTICLE_BUDGET, (t, i) => {
    "worklet";
    const { d } = scene.value;
    const o = i * DRAW_STRIDE;
    t.set(d[o + D.scos], d[o + D.ssin], d[o + D.tx], d[o + D.ty]);
  });
  const colors = useColorBuffer(PARTICLE_BUDGET, (c, i) => {
    "worklet";
    const { s, d } = scene.value;
    const o = i * DRAW_STRIDE;
    c[0] = d[o + D.r];
    c[1] = d[o + D.g];
    c[2] = d[o + D.b];
    c[3] = i < s.live ? d[o + D.a] : 0;
  });

  if (!sheet) return null;
  return (
    <Canvas style={[StyleSheet.absoluteFill, { zIndex: layer }]} pointerEvents="none" testID="particles">
      <Group clip={rrect(rect(cloth.x, cloth.y, cloth.w, cloth.h + cloth.corner), cloth.corner, cloth.corner)}>
        {initial.rings.map((_, i) => RingLook.map((line, n) => (
          <RingLine key={`${i}:${line.off}`} scene={scene} i={i} off={line.off * scale} width={line.width * scale} col={line.col} />
        )))}
      </Group>
      <Atlas image={sheet} sprites={sprites} transforms={transforms} colors={colors} colorBlendMode="modulate" />
    </Canvas>
  );
}
