import { afterFrames } from "@/lib/motion";
import { drawsOnGpu } from "./drawsOnGpu";
import { markFeltWarm } from "./feltWarm";

let warmed = false;

/** Loads CanvasKit and the Skia felt chunk once, when the page is first idle, so the first deal does not start them. */
export function warmFelt(): void {
  if (warmed) return;
  warmed = true;
  const load = () => {
    if (!drawsOnGpu()) return;
    import("./feltSkiaBoundary")
      .then((m) => m.canvasKitLoads())
      .then((loaded) => loaded ? import("./skiaCanvases").then(markFeltWarm) : undefined)
      .catch(() => {});
  };
  if (typeof requestIdleCallback === "function") requestIdleCallback(load);
  else afterFrames(2, load);
}
