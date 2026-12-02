import React, { useEffect, useLayoutEffect, useMemo, useState, type ComponentProps, type ReactElement } from "react";
import { Image, StyleSheet, View } from "react-native";
import { useDerivedValue, type SharedValue } from "react-native-reanimated";
import { BlendMode, Canvas, ClipOp, FilterMode, MipmapMode, Picture, Skia, TileMode, type SkImage } from "@shopify/react-native-skia";
import { CardGloss, Layer, Scrim, withAlpha } from "@/lib/theme";
import { a11yHidden } from "@/lib/a11y";
import { useCardBackId } from "@/lib/cosmetics";
import { CARD_BACK_H, CARD_BACK_W, cardRadius } from "@/components/cardFaceModel";
import type { ArcCard } from "@/components/tableArc";
import { bandBox, cardGloss, foilGlint, glossSpot, type GlossLight } from "./cardGloss";
import type { FanGloss } from "./FanGloss";
import type { GlossTracks } from "./glossTrackStore";
import { SPOT_STOPS, STREAK_STOPS } from "./glossStops";
import { GLINT_ART } from "./LampGloss";
import { levelShade } from "./rail";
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
  /** Its size in pixels: the density file the platform picks, as `Image.resolveAssetSource` names it. */
  w: number;
  h: number;
}

function useSprite(art: number): Sprite | null {
  const [sprite, setSprite] = useState<Sprite | null>(null);
  useEffect(() => {
    let live = true;
    const source = Image.resolveAssetSource(art);
    if (!source?.width || !source.height) return;
    const { uri, width, height } = source;
    void (async () => {
      const image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(uri));
      const scale = source.scale ?? 1;
      if (live && image) setSprite({ image, w: width * scale, h: height * scale });
    })().catch(() => {});
    return () => {
      live = false;
    };
  }, [art]);
  return sprite;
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

const BAND = [withAlpha("#FFFFFF", 0), "#FFFFFF", withAlpha("#FFFFFF", 0)].map((c) => Skia.Color(c));

function Lit({ light, shade, s, cards, boxW, backScale, rects, ids, sprite }: LitProps) {
  const w = CARD_BACK_W(backScale);
  const h = CARD_BACK_H(backScale);
  const fixed = useMemo(() => {
    const stops = (list: typeof SPOT_STOPS | typeof STREAK_STOPS) => list.map((p) => Skia.Color(withAlpha(p.color, p.alpha)));
    const streak = bandBox(w, h, CardGloss.streak.width);
    return {
      spot: Skia.Shader.MakeRadialGradient({ x: 0, y: 0 }, CardGloss.spot.radius * s, stops(SPOT_STOPS), SPOT_STOPS.map((p) => p.at), TileMode.Clamp),
      streak: Skia.Shader.MakeLinearGradient({ x: 0, y: -streak.h / 2 }, { x: 0, y: streak.h / 2 }, stops(STREAK_STOPS), STREAK_STOPS.map((p) => p.at), TileMode.Clamp),
      streakRect: { x: -streak.w / 2, y: -streak.h / 2, width: streak.w, height: streak.h },
      foilHalf: bandBox(w, h, CardGloss.foil.width).h / 2,
      card: { rect: { x: 0, y: 0, width: w, height: h }, rx: cardRadius(w), ry: cardRadius(w) },
      shade: Skia.Color(Scrim.solid),
    };
  }, [w, h, s]);
  const over = useMemo(() => cards.map((a, i) => cards.flatMap((b, j) => (j > i && Math.hypot(b.x - a.x, b.y - a.y) < Math.hypot(w, h) ? [j] : []))), [cards, w, h]);
  const glyph = useMemo(
    () => (sprite ? sprite.image.makeShaderOptions(TileMode.Decal, TileMode.Decal, FilterMode.Linear, MipmapMode.None, Skia.Matrix().scale(w / sprite.w, h / sprite.h)) : null),
    [sprite, w, h]
  );

  const recorder = useMemo(() => Skia.PictureRecorder(), []);
  const picture = useDerivedValue(() => {
    const canvas = recorder.beginRecording();
    const all = rects.value;
    const lamp = light.value;
    const shadeAlpha = levelShade(shade.value);
    const { card } = fixed;
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    // Into back i's own frame and out again, by hand: a restore would also drop the clip just set in it.
    const frame = (i: number, into: boolean) => {
      const c = cards[i]!;
      const cx = boxW / 2 + c.x + w / 2;
      const cy = c.y + h / 2;
      if (into) {
        canvas.translate(cx, cy);
        canvas.rotate(c.rot, 0, 0);
        canvas.translate(-w / 2, -h / 2);
      } else {
        canvas.translate(w / 2, h / 2);
        canvas.rotate(-c.rot, 0, 0);
        canvas.translate(-cx, -cy);
      }
    };
    canvas.translate(w, w);
    for (let i = 0; i < ids.length; i++) {
      const rect = all[ids[i]!];
      if (!rect) continue;
      canvas.save();
      for (const j of over[i]!) {
        frame(j, true);
        canvas.clipRRect(card, ClipOp.Difference, true);
        frame(j, false);
      }
      frame(i, true);
      canvas.clipRRect(card, ClipOp.Intersect, true);

      const spot = glossSpot(rect.x, rect.y, w / s, h / s, lamp);
      canvas.save();
      canvas.translate(spot.spot.x * s, spot.spot.y * s);
      paint.setShader(fixed.spot);
      paint.setAlphaf(spot.spotAlpha);
      canvas.drawCircle(0, 0, CardGloss.spot.radius * s, paint);
      canvas.restore();

      const g = cardGloss(rect.x, rect.y, w / s, h / s, lamp);
      canvas.save();
      canvas.translate(w / 2 + g.band.x * s, h / 2 + g.band.y * s);
      canvas.rotate((g.ang * 180) / Math.PI, 0, 0);
      paint.setShader(fixed.streak);
      paint.setAlphaf(g.a);
      canvas.drawRect(fixed.streakRect, paint);
      canvas.restore();

      if (glyph) {
        const f = foilGlint(rect.x, rect.y, rect.rot, w / s, h / s, lamp);
        paint.setShader(glyph);
        paint.setAlphaf(f.edge);
        canvas.drawRect(card.rect, paint);
        const mx = w / 2 + f.band.x * s;
        const my = h / 2 + f.band.y * s;
        const nx = -Math.sin(f.ang) * fixed.foilHalf;
        const ny = Math.cos(f.ang) * fixed.foilHalf;
        const across = Skia.Shader.MakeLinearGradient({ x: mx - nx, y: my - ny }, { x: mx + nx, y: my + ny }, BAND, null, TileMode.Clamp);
        paint.setShader(Skia.Shader.MakeBlend(BlendMode.DstIn, glyph, across));
        paint.setAlphaf((f.peak - f.edge) / (1 - f.edge));
        canvas.drawRect(card.rect, paint);
      }

      if (shadeAlpha > 0) {
        paint.setShader(null);
        paint.setColor(fixed.shade);
        paint.setAlphaf(shadeAlpha);
        canvas.drawRect(card.rect, paint);
      }
      canvas.restore();
    }
    return recorder.finishRecordingAsPicture();
  });

  return <Picture picture={picture} />;
}

// Over the backs as their shade is: iOS does not paint siblings in tree order.
const styles = StyleSheet.create({ over: { zIndex: Layer.levelShade } });
