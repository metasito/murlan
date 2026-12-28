/**
 * Applies `patches/` after an install. patch-package is a dev dependency, so `npm ci --omit=dev` has
 * none to run: the patches are for the client build and the tests, and the one on a server package,
 * skia's, reaches only its iOS sources (tests/server/productionInstall.test.ts).
 */
import { findPackageJSON } from "node:module";
import { spawnSync } from "node:child_process";
import path from "node:path";

const manifest = (() => {
  try {
    return findPackageJSON("patch-package", import.meta.url);
  } catch {
    return undefined;
  }
})();

if (manifest) {
  const { status } = spawnSync(process.execPath, [path.join(path.dirname(manifest), "index.js")], { stdio: "inherit" });
  process.exitCode = status ?? 1;
} else {
  console.log("patch-package is not installed (a production install): patches/ is not applied.");
}
