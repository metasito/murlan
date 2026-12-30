// No player opens the capture screen, so it stays out of the web first load (docs/engineering/BUNDLE.md).
import { lazy, Suspense } from "react";
import { tableChunk } from "@/components/tableChunk";
import { SkiaLoadFailed } from "@/components/table/skiaLoadFailed";

const Harness = lazy(async () => ({ default: (await tableChunk()).CaptureHarness }));

export const CaptureSlot = () => (
  <SkiaLoadFailed>
    <Suspense fallback={null}>
      <Harness />
    </Suspense>
  </SkiaLoadFailed>
);
