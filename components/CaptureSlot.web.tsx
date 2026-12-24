// No player opens the capture screen, so it stays out of the web first load (docs/BUNDLE.md).
import { lazy, Suspense } from "react";
import { SkiaLoadFailed } from "@/components/table/skiaLoadFailed";

const Harness = lazy(async () => ({ default: (await import("./CaptureHarness")).CaptureHarness }));

export const CaptureSlot = () => (
  <SkiaLoadFailed>
    <Suspense fallback={null}>
      <Harness />
    </Suspense>
  </SkiaLoadFailed>
);
