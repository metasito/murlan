import { useEffect, useState } from "react";
import { Image, StyleSheet } from "react-native";
import { Atlas, Canvas, Fill, Skia, useRSXformBuffer, type SkImage } from "@shopify/react-native-skia";
import { Easing, useDerivedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { useOwnedValue } from "@/lib/motion";
import { ATLAS, BACK, BACK_CELL, CARD, CARDS, CELL, FACES, isFace, PROOF_MS, proofPose, proofShade, SHADES, type ProofProps, type ProofScene } from "./model";

const cellOf = (n: number) => ({ x: (n % CELL.across) * CELL.w, y: Math.floor(n / CELL.across) * CELL.h });

async function sheetOf(): Promise<SkImage | null> {
  const images = await Promise.all([...FACES, BACK].map(async (source) => Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(Image.resolveAssetSource(source)!.uri))));
  const surface = Skia.Surface.Make(ATLAS.w, ATLAS.h);
  if (!surface || images.some((image) => image === null)) return null;
  const paint = Skia.Paint();
  images.forEach((image, n) => {
    const { x, y } = cellOf(n);
    surface.getCanvas().drawImageRect(image!, Skia.XYWHRect(0, 0, image!.width(), image!.height()), Skia.XYWHRect(x, y, CELL.w, CELL.h), paint);
  });
  return surface.makeImageSnapshot();
}

let held: SkImage | null = null;

/** Kept once made, so that only the first showing waits for it. */
function useSheet(): SkImage | null {
  const [sheet, setSheet] = useState(held);
  useEffect(() => {
    if (sheet) return;
    void sheetOf().then((made) => {
      held = made;
      setSheet(made);
    });
  }, [sheet]);
  return sheet;
}

const SPRITES = Array.from({ length: CARDS }, (_, k) => {
  const { x, y } = cellOf(isFace(CARDS - 1 - k) ? CARDS - 1 - k : BACK_CELL);
  return Skia.XYWHRect(x, y, CELL.w, CELL.h);
});

function Shade({ i, scene, clock }: { i: number; scene: ProofScene; clock: SharedValue<number> }) {
  const opacity = useDerivedValue(() => proofShade(scene, i, clock.value));
  return <Fill color="black" opacity={opacity} />;
}

export function ProofSurface({ scene, w, h }: ProofProps) {
  const sheet = useSheet();
  const clock = useOwnedValue(0);
  const loaded = sheet !== null;
  useEffect(() => {
    if (loaded) clock.set(withTiming(PROOF_MS[scene], { duration: PROOF_MS[scene], easing: Easing.linear }));
  }, [clock, scene, loaded]);
  const transforms = useRSXformBuffer(CARDS, (t, k) => {
    "worklet";
    const p = proofPose(scene, CARDS - 1 - k, clock.value, w, h);
    const s = (p.scale * CARD.w) / CELL.w;
    const cos = s * Math.cos(p.turn);
    const sin = s * Math.sin(p.turn);
    t.set(cos, sin, p.x - (cos * CELL.w) / 2 + (sin * CELL.h) / 2, p.y - (sin * CELL.w) / 2 - (cos * CELL.h) / 2);
  });
  if (!sheet) return null;
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      {Array.from({ length: SHADES }, (_, i) => <Shade key={i} i={i} scene={scene} clock={clock} />)}
      <Atlas image={sheet} sprites={SPRITES} transforms={transforms} />
    </Canvas>
  );
}
