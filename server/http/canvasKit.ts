import { createRequire } from "node:module";
import path from "node:path";

export function canvasKitDir(_skiaPackageJson?: string): string {
  return path.dirname(createRequire(import.meta.url).resolve("canvaskit-wasm/bin/full/canvaskit.wasm"));
}
