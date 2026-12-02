// The native particle layer: one Skia <Atlas> over the felt, its simulation stepped on the UI
// thread in one frame callback. The web's is `particleLayer.web.tsx`.
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { StyleSheet } from "react-native";
import {
  Atlas,
  BlurMask,
  BlurStyle,
  Canvas,
  Group,
  Oval,
  PaintStyle,
  rect,
  Skia,
  StrokeCap,
  TileMode,
  useColorBuffer,
  useRectBuffer,
  useRSXformBuffer,
  type SkImage,
} from "@shopify/react-native-skia";
import { useAnimatedReaction, useDerivedValue, useSharedValue, type FrameInfo, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { traceOnset, useTraceSource } from "@/lib/e2eTrace";
import { useDuring } from "@/lib/motion";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { RestAir } from "@/lib/tokens";
import { MOTES, type MothPose } from "./air";
import type { Lamp } from "./lampRig";
import type { LampRig } from "./useLampRig";
import { bombFx, landingDust, PARTICLE_BUDGET, spawn, type ParticleEmitter } from "./particles";
import { startEmber } from "./ember";
import { startRain } from "./coneRain";
import { useGreyLayer } from "./greyLayer";
import { useLandingReaction } from "./useLandingReaction";
import { useBombBeat } from "./useBombBeat";
import type { LandingSignal } from "./useFlightClock";
import { ambientSleep, CELLS, createScene, D, DRAW_STRIDE, sceneAsleep, sceneIdle, SHEET, SPARK_LEN, SPRITE_R, stepDue, stepScene, type Scene } from "./particleSprites";

interface Field extends Scene {
  due: number;
}

function bakeSheet(): SkImage | null {
  const surface = Skia.Surface.Make(SHEET.width, SHEET.height);
  if (!surface) return null;
  const canvas = surface.getCanvas();
  const white = Skia.Color("white");
  for (const cell of CELLS) {
    const x = cell.x + cell.cx;
    const y = cell.y + cell.cy;
    // A canvas `shadowBlur` of b is a Gaussian of sigma b/2 under the crisp shape.
    for (const sigma of cell.glow ? [(cell.glow * SPRITE_R) / 2, 0] : [0]) {
      const paint = Skia.Paint();
      paint.setAntiAlias(true);
      paint.setColor(white);
      if (sigma) paint.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, sigma, false));
      if (cell.shape === "soft") {
        paint.setShader(
          Skia.Shader.MakeRadialGradient({ x, y }, SPRITE_R, [white, Skia.Color("transparent")], null, TileMode.Clamp)
        );
        canvas.drawRect(Skia.XYWHRect(x - SPRITE_R, y - SPRITE_R, 2 * SPRITE_R, 2 * SPRITE_R), paint);
      } else if (cell.shape === "spark") {
        paint.setStyle(PaintStyle.Stroke);
        paint.setStrokeWidth(2 * SPRITE_R);
        paint.setStrokeCap(StrokeCap.Round);
        canvas.drawLine(x, y, x + SPARK_LEN, y, paint);
      } else {
        canvas.drawCircle(x, y, SPRITE_R, paint);
      }
    }
  }
  return surface.makeImageSnapshot();
}

// `moth` is written only while one flies: `field` changes every frame, and shapes derived from it would rebuild with it.
/** Native motes between their 30 Hz steps: the callback releases and a JS timer wakes it, so a frame between steps runs nothing. */
interface Nap {
  /** `performance.now()` on the UI thread when the callback released; NaN while it runs. */
  at: SharedValue<number>;
  wakeIn: (ms: number) => void;
}

function stepper(field: SharedValue<Field>, lamp: SharedValue<Lamp>, still: SharedValue<boolean>, moth: SharedValue<MothPose | null>, paused: SharedValue<boolean>, nap: Nap) {
  // The timer wakes a frame early: the frame after it is the one the step falls due on.
  const sleep = (v: Field, span: number): boolean => {
    "worklet";
    const s = ambientSleep(v, v.due + span, still.value);
    if (s === null) return true;
    nap.at.value = performance.now();
    scheduleOnRN(nap.wakeIn, s * 1000);
    return false;
  };
  return (frame: FrameInfo): boolean => {
    "worklet";
    const v = field.value;
    if (paused.value && sceneIdle(v) && v.air.mothT < 0) return false;
    const l = lamp.value;
    const napped = nap.at.value;
    nap.at.value = NaN;
    const span = (frame.timeSincePreviousFrame ?? 0) / 1000;
    const frameS = Number.isNaN(napped) ? span : (performance.now() - napped) / 1000;
    v.due += frameS;
    if (!stepDue(v, v.due, frameS, still.value)) return sleep(v, span);
    if (sceneAsleep(v, l, still.value)) return false;
    // Held still, the time owed spans the sleep: stepping it all at once would jump the light.
    const dt = Math.min(0.05, still.value ? frameS : v.due);
    v.due = 0;
    if (stepScene(v, l, dt, still.value, Math.random)) scheduleOnRN(traceOnset, "moment", "moth");
    const p = v.moth;
    if (p || moth.value) moth.value = p;
    field.modify(undefined, true);
    return sleep(v, span);
  };
}

const ovalOf = (cx: number, cy: number, rx: number, ry: number) => {
  "worklet";
  return rect(cx - rx, cy - ry, 2 * rx, 2 * ry);
};

const wingOf = (p: MothPose | null, side: number) => {
  "worklet";
  return p ? ovalOf(p.mx + side * p.wing, p.my, p.wing, p.wingRy) : ovalOf(0, 0, 0, 0);
};

export function ParticleLayer({ ref, rig, landing, grey }: {
  ref?: Ref<ParticleEmitter>;
  rig: Pick<LampRig, "lamp" | "now" | "sx" | "sy" | "paused">;
  /** The landing dust is thrown on the contact frame, on this thread. */
  landing: SharedValue<LandingSignal>;
  grey?: SharedValue<number>;
}) {
  const { lamp, sx, sy, paused } = rig;
  const greyLayer = useGreyLayer(grey);
  const [sheet] = useState(bakeSheet);
  const [initial] = useState<Field>(() => ({ ...createScene(Math.random), due: 0 }));
  const field = useSharedValue(initial);
  const moth = useSharedValue<MothPose | null>(null);
  const reduced = usePrefersReducedMotion();
  const still = useSharedValue(reduced);
  // The compiler drops a `useCallback` around a worklet — useLampRig.ts.
  const napAt = useSharedValue(NaN);
  const wakeRef = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [nap] = useState<Nap>(() => ({
    at: napAt,
    wakeIn: (ms: number) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => wakeRef.current?.(), ms);
    },
  }));
  const [onFrame] = useState(() => stepper(field, lamp, still, moth, paused, nap));
  const wake = useDuring(onFrame, true);
  useEffect(() => {
    wakeRef.current = wake;
    return () => clearTimeout(timer.current);
  }, [wake]);
  useEffect(() => {
    still.set(reduced);
    wake();
  }, [reduced, still, wake]);
  useAnimatedReaction(
    () => lamp.value.t,
    () => {
      if (still.value) wake();
    }
  );
  useAnimatedReaction(
    () => paused.value,
    (now) => {
      if (!now) wake();
    }
  );
  useLandingReaction(landing, (l) => {
    "worklet";
    const dust = landingDust(l, reduced, sx, sy, Math.random);
    field.modify((v) => {
      "worklet";
      for (const p of dust) spawn(v.s, p);
      return v;
    }, true);
    wake();
  });
  useBombBeat(landing, reduced, (l) => {
    "worklet";
    const fx = bombFx(l, still.value, sx, sy, Math.random);
    field.modify((v) => {
      "worklet";
      for (const p of fx) spawn(v.s, p);
      return v;
    }, true);
    wake();
    scheduleOnRN(traceOnset, "moment", "bombFx");
  });

  useTraceSource("live", useCallback(() => field.value.s.live + MOTES, [field]));
  useTraceSource("dropped", useCallback(() => field.value.s.dropped, [field]));
  useTraceSource("motes", useCallback(() => field.value.lit, [field]));
  useTraceSource(
    "moth",
    useCallback(() => {
      const p = moth.value;
      return p && { x: p.mx * sx, y: p.my * sy };
    }, [moth, sx, sy])
  );

  useImperativeHandle(ref, () => ({
    emit(spawns) {
      field.modify((v) => {
        "worklet";
        for (const p of spawns) spawn(v.s, p);
        return v;
      }, true);
      wake();
    },
    ember(from, to) {
      if (reduced) return;
      field.modify((v) => {
        "worklet";
        startEmber(v.ember, from, to);
        return v;
      }, true);
      wake();
    },
    rain() {
      if (reduced) return;
      field.modify((v) => {
        "worklet";
        startRain(v.rain);
        return v;
      }, true);
      wake();
    },
  }), [field, reduced, wake]);

  const sprites = useRectBuffer(PARTICLE_BUDGET, (r, i) => {
    "worklet";
    const { s, d } = field.value;
    const o = i * DRAW_STRIDE;
    if (i < s.live + MOTES) r.setXYWH(d[o + D.x], d[o + D.y], d[o + D.w], d[o + D.h]);
    else r.setXYWH(0, 0, 0, 0);
  });
  const transforms = useRSXformBuffer(PARTICLE_BUDGET, (t, i) => {
    "worklet";
    const { d } = field.value;
    const o = i * DRAW_STRIDE;
    t.set(d[o + D.scos], d[o + D.ssin], d[o + D.tx], d[o + D.ty]);
  });
  const colors = useColorBuffer(PARTICLE_BUDGET, (c, i) => {
    "worklet";
    const { s, d } = field.value;
    const o = i * DRAW_STRIDE;
    c[0] = d[o + D.r];
    c[1] = d[o + D.g];
    c[2] = d[o + D.b];
    c[3] = i < s.live + MOTES ? d[o + D.a] : 0;
  });
  const shadow = useDerivedValue(() => {
    const p = moth.value;
    return p ? ovalOf(0, 0, p.shadowRx, p.shadowRy) : ovalOf(0, 0, 0, 0);
  });
  const shadowAt = useDerivedValue(() => {
    const p = moth.value;
    return p ? [{ translateX: p.sx }, { translateY: p.sy }, { rotate: p.shadowRot }] : [];
  });
  const leftWing = useDerivedValue(() => wingOf(moth.value, -1));
  const rightWing = useDerivedValue(() => wingOf(moth.value, 1));

  if (!sheet) return null;
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none" testID="particle-skia">
      <Group transform={[{ scaleX: sx }, { scaleY: sy }]} layer={greyLayer}>
        <Atlas image={sheet} sprites={sprites} transforms={transforms} colors={colors} colorBlendMode="modulate" />
        <Group transform={shadowAt}>
          <Oval rect={shadow} color={RestAir.mothShadow}>
            <BlurMask blur={RestAir.mothShadowBlur} style="normal" />
          </Oval>
        </Group>
        <Oval rect={leftWing} color={RestAir.moth} />
        <Oval rect={rightWing} color={RestAir.moth} />
      </Group>
    </Canvas>
  );
}
