import { BlendMode, ClipOp, Skia, TileMode, type SkCanvas, type SkShader } from "@shopify/react-native-skia";
import { CardGloss, Scrim, withAlpha } from "@/lib/theme";
import { cardRadius } from "@/components/cardFaceModel";
import type { ArcCard } from "@/components/tableArc";
import { bandBox, cardGloss, foilGlint, glossSpot, type GlossLight } from "./cardGloss";
import type { CardRects } from "./cardRects";
import { SPOT_STOPS, STREAK_STOPS } from "./glossStops";
import { levelShade } from "./rail";

const BAND = [withAlpha("#FFFFFF", 0), "#FFFFFF", withAlpha("#FFFFFF", 0)].map((c) => Skia.Color(c));

export function fixedFor(w: number, h: number, s: number) {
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
}

type Fixed = ReturnType<typeof fixedFor>;

interface FanPaint {
  rects: CardRects;
  lamp: GlossLight;
  level: number;
  s: number;
  cards: readonly ArcCard[];
  boxW: number;
  w: number;
  h: number;
  ids: readonly string[];
  over: number[][];
  fixed: Fixed;
  glyph: SkShader | null;
}

/** One picture of the fan's gloss, drawn on whatever canvas it is given: a back's layers are clipped to what the backs painted over it leave showing. */
export function paintFan(canvas: SkCanvas, { rects, lamp, level, s, cards, boxW, w, h, ids, over, fixed, glyph }: FanPaint): void {
  "worklet";
  const all = rects;
  const shadeAlpha = levelShade(level);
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
}

