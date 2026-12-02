import React, { useEffect, useLayoutEffect, useMemo, useState, type ComponentProps, type ReactElement } from "react";
import { Asset } from "expo-asset";
import { Image, StyleSheet, View } from "react-native";
import { useDerivedValue, type SharedValue } from "react-native-reanimated";
import { Canvas, FilterMode, MipmapMode, Picture, Skia, TileMode, type SkImage } from "@shopify/react-native-skia";
import { Layer } from "@/lib/theme";
import { a11yHidden } from "@/lib/a11y";
import { useCardBackId } from "@/lib/cosmetics";
import { CARD_BACK_H, CARD_BACK_W } from "@/components/cardFaceModel";
import type { ArcCard } from "@/components/tableArc";
import { type GlossLight } from "./cardGloss";
import type { FanGloss } from "./FanGloss";
import type { GlossTracks } from "./glossTrackStore";
import { GLINT_ART } from "./LampGloss";
import { fixedFor, paintFan } from "./fanGlossPaint";
import { useCardTable, type OwnedRects } from "./useCardRects";

export type FanGlossSlotProps = Omit<ComponentProps<typeof FanGloss>, "tracks"> & {
  /** Web's compositor tracks; native has none. */
  tracks?: GlossTracks;
  /** The fan's own rects, and each back's key in them in paint order. */
  rects: OwnedRects;
  ids: readonly string[];
};

/**
 * Native: the lamp's gloss, foil glint and level shade over one opponent's fan, drawn in one canvas for the fan instead
 * of as views on every back (plan Q6). Each back gets the layers `LampGloss`, `FoilGlint` and `LevelShade` would give
 * it, posed from the same light, clipped to what the backs painted over it leave showing.
 */
export function FanGlossSlot({ felt, cards, box, backScale, tilt, onCover, rects, ids }: FanGlossSlotProps): ReactElement | null {
  const table = useCardTable();
  const sprite = useSprite(GLINT_ART[useCardBackId()]());
  useLayoutEffect(() => {
    onCover(true);
    return () => onCover(false);
  }, [onCover]);
  if (!table) return null;
  const w = CARD_BACK_W(backScale);
  return (
    <View testID="fan-gloss" pointerEvents="none" style={[tilt, styles.over]} {...a11yHidden()}>
      <Canvas style={{ position: "absolute", left: -w, top: -w, width: box.w + 2 * w, height: box.h + 2 * w }}>
        <Lit light={table.stillLight} shade={table.shadeLevel} s={felt.s} cards={cards} boxW={box.w} backScale={backScale} rects={rects} ids={ids} sprite={sprite} />
      </Canvas>
    </View>
  );
}

interface Sprite {
  image: SkImage;
  art: number;
  /** Its size in pixels: the density file the platform picks, as `Image.resolveAssetSource` names it. */
  w: number;
  h: number;
}

function useSprite(art: number): Sprite | null {
  const [sprite, setSprite] = useState<Sprite | null>(null);
  useEffect(() => {
    let live = true;
    let made: SkImage | null = null;
    const source = Image.resolveAssetSource(art);
    if (!source?.width || !source.height) return;
    const { width, height } = source;
    void (async () => {
      // Not `source.uri`: a release build on Android names a drawable there, which no URI loader reads.
      const asset = await Asset.fromModule(art).downloadAsync();
      const image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(asset.localUri ?? asset.uri));
      if (!image) return;
      if (!live) return image.dispose();
      made = image;
      const scale = source.scale ?? 1;
      setSprite({ image, art, w: width * scale, h: height * scale });
    })().catch(() => {});
    return () => {
      live = false;
      made?.dispose();
    };
  }, [art]);
  // A sprite of the last back is never drawn from once its image is released.
  return sprite?.art === art ? sprite : null;
}

interface LitProps {
  light: SharedValue<GlossLight>;
  shade: SharedValue<number>;
  s: number;
  cards: readonly ArcCard[];
  boxW: number;
  backScale: number;
  rects: OwnedRects;
  ids: readonly string[];
  sprite: Sprite | null;
}

function Lit({ light, shade, s, cards, boxW, backScale, rects, ids, sprite }: LitProps) {
  const w = CARD_BACK_W(backScale);
  const h = CARD_BACK_H(backScale);
  const fixed = useMemo(() => fixedFor(w, h, s), [w, h, s]);
  const over = useMemo(() => cards.map((a, i) => cards.flatMap((b, j) => (j > i && Math.hypot(b.x - a.x, b.y - a.y) < Math.hypot(w, h) ? [j] : []))), [cards, w, h]);
  const glyph = useMemo(
    () => (sprite ? sprite.image.makeShaderOptions(TileMode.Decal, TileMode.Decal, FilterMode.Linear, MipmapMode.None, Skia.Matrix().scale(w / sprite.w, h / sprite.h)) : null),
    [sprite, w, h]
  );

  const recorder = useMemo(() => Skia.PictureRecorder(), []);
  const picture = useDerivedValue(() => {
    const canvas = recorder.beginRecording();
    paintFan(canvas, { rects: rects.value, lamp: light.value, level: shade.value, s, cards, boxW, w, h, ids, over, fixed, glyph });
    return recorder.finishRecordingAsPicture();
  });

  return <Picture picture={picture} />;
}


// Over the backs as their shade is: iOS does not paint siblings in tree order.
const styles = StyleSheet.create({ over: { zIndex: Layer.levelShade } });
