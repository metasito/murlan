// tests/native/fanGlossPaint.test.tsx — the fan's gloss picture, recorded onto a canvas that counts: every back is lit
// once inside its own clip, what a later back covers is cut out of it, and the sprite's glint is drawn only with a sprite.
import { describe, it, expect } from '@jest/globals';
import type { SkCanvas, SkShader } from '@shopify/react-native-skia';

import { fixedFor, paintFan } from '@/components/table/fanGlossPaint';
import type { CardRects } from '@/components/table/cardRects';
import type { GlossLight } from '@/components/table/cardGloss';

const w = 40;
const h = 58;
const lamp: GlossLight = { lx: 437, ly: 140, level: 0.75, r: 1, t: 0 };

function recording() {
  const calls: Record<string, number> = {};
  const canvas = new Proxy({}, {
    get: (_, name: string) => () => {
      calls[name] = (calls[name] ?? 0) + 1;
    },
  }) as unknown as SkCanvas;
  return { canvas, calls };
}

function paint(n: number, spread: number, over: { glyph?: SkShader | null; level?: number; missing?: number } = {}) {
  const ids = Array.from({ length: n }, (_, i) => `fan:top:${i}`);
  const cards = ids.map((_, i) => ({ x: i * spread, y: 0, rot: 0 }));
  const rects: CardRects = Object.fromEntries(ids.flatMap((id, i) => (i === over.missing ? [] : [[id, { x: 437 + i * 4, y: 40, w, h, rot: 0, back: true, lift: 0, glow: 0, seen: 1 }]])));
  const overlaps = cards.map((a, i) => cards.flatMap((b, j) => (j > i && Math.hypot(b.x - a.x, 0) < Math.hypot(w, h) ? [j] : [])));
  const out = recording();
  paintFan(out.canvas, { rects, lamp, level: over.level ?? 0.75, s: 1, cards: cards as never, boxW: 300, w, h, ids, over: overlaps, fixed: fixedFor(w, h, 1), glyph: over.glyph ?? null });
  return { ...out, clips: out.calls.clipRRect ?? 0 };
}

describe('the fan gloss picture', () => {
  it('lights each back once inside its own clip', () => {
    expect(paint(4, 200).clips).toBe(4);
  });

  it('cuts what a later back covers out of the back beneath it, and nothing for backs that clear each other', () => {
    expect(paint(3, 10).clips).toBe(3 + 3);
    expect(paint(3, 200).clips).toBe(3);
  });

  it('shrinks to the backs there are, and skips one with no rect', () => {
    expect(paint(2, 200).clips).toBe(2);
    expect(paint(4, 200, { missing: 1 }).clips).toBe(3);
  });

  it('draws the glint only with its sprite, and the level shade only below full light', () => {
    const sprite = {} as SkShader;
    const bare = paint(2, 200, { level: 1 });
    const glinted = paint(2, 200, { glyph: sprite, level: 1 });
    expect(glinted.calls.drawRect! - bare.calls.drawRect!).toBe(4);
    expect(paint(2, 200, { level: 0.5 }).calls.drawRect!).toBeGreaterThan(paint(2, 200, { level: 1 }).calls.drawRect!);
  });
});
