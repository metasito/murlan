// The fan's gloss stays out of the web first load (docs/BUNDLE.md): it is its own chunk. Until it has drawn, and for good where it fails to load, the backs draw their own (`CardFan`).
import { lazy, Suspense } from "react";
import type { FanGlossSlotProps } from "./FanGlossSlot";
import { SkiaLoadFailed } from "./feltSkia.web";

const load = () => import("./FanGloss");
const Gloss = lazy(async () => ({ default: (await load()).FanGloss }));

// Asked for as the app starts, once its first load has run: a table finds the chunk waiting.
void load().catch(() => {});

export function FanGlossSlot({ tracks, rects: _rects, ids: _ids, ...props }: FanGlossSlotProps) {
  if (!tracks) return null;
  return (
    <SkiaLoadFailed>
      <Suspense fallback={null}>
        <Gloss {...props} tracks={tracks} />
      </Suspense>
    </SkiaLoadFailed>
  );
}
