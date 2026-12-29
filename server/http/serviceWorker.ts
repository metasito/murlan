import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { SCREEN_PATTERNS } from "./clientRoutes.ts";
import { CONTENT_HASHED } from "./staticPaths.ts";

/** The fonts and opening pictures `public/index.html` names by a fixed address. */
const OPENING = /\.(woff2|webp)$/;

/** What a table against bots draws that home does not fetch by itself: the small faces, less the four-colour deck's own, and the backs in the one density a browser asks for. */
const CARDS = /\/images\/cards\/(faces\/[a-z0-9]+_(of_[a-z]+|bw|colored)|back_[a-z]+)\.[0-9a-f]{32}\.webp$/;

/** Takes the place of a worker already installed, empties what it kept and leaves no worker behind. */
const RETIRED = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith("murlan-")) await caches.delete(name);
  await self.registration.unregister();
})()));
`;

/**
 * What `/sw.js` answers: `public/sw.js` behind the list of this build's files, or the script that
 * removes it where the deploy sets `WEB_SERVICE_WORKER=off`. Null for a build that has no worker.
 */
export function workerScript(distPath: string, page: string): string | null {
  if (process.env.WEB_SERVICE_WORKER === "off") return RETIRED;
  const source = path.join(distPath, "sw.js");
  if (!existsSync(source)) return null;
  const worker = readFileSync(source, "utf8");
  const all = readdirSync(distPath, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `/${path.relative(distPath, path.join(entry.parentPath, entry.name)).split(path.sep).join("/")}`)
    .sort();
  const files = all.filter((file) => CONTENT_HASHED.test(file));
  const first = files.filter((file) => page.includes(file));
  const hashedFonts = first.some((file) => file.endsWith(".woff2"));
  const build = {
    version: createHash("sha256").update(worker).update(page).update(all.join()).digest("hex").slice(0, 16),
    first,
    play: files.filter((file) => !first.includes(file) && (file.endsWith(".js") || CARDS.test(file))),
    fixed: all.filter((file) => !CONTENT_HASHED.test(file) && OPENING.test(file) && !(hashedFonts && file.endsWith(".woff2"))),
    files,
  };
  return `const BUILD = ${JSON.stringify(build)};\nconst SCREENS = [${SCREEN_PATTERNS.join(", ")}];\n${worker}`;
}
