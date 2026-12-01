// Skia's own web MakeOffscreen opens a WebGL context per call and never closes it; past sixteen,
// Chromium loses the oldest, which can be the table's own canvas (tests/ui-rules/bakeContext.test.ts).
import { Skia, type SkSurface } from "@shopify/react-native-skia";
import { JsiSkSurface } from "@shopify/react-native-skia/lib/module/skia/web/JsiSkSurface";
import { oneContext } from "./bakeContext";

let target: ReturnType<typeof oneContext> | undefined;

/** A GPU surface to bake on, `width` × `height` device pixels, on the one context every bake shares; `null` where none can be made. */
export function bakeSurface(width: number, height: number): SkSurface | null {
  if (typeof OffscreenCanvas === "undefined") return Skia.Surface.Make(width, height);
  if (target === undefined) target = oneContext(CanvasKit, () => new OffscreenCanvas(1, 1));
  const surface = target(width, height);
  return surface && new JsiSkSurface(CanvasKit, surface);
}
