#!/usr/bin/env node
// Writes `<file>.br` (quality 11) and `<file>.gz` beside every content-hashed,
// compressible file under dist/, for server/http/precompressed.ts to serve.
//
// First it copies each font index.html names to a content-hashed name and names that one instead,
// so a font is kept for a year and asked for again only by a build that changed it. The fixed name
// stays for the legal pages (server/http/legalPages.ts).
//
// Run with: node scripts/build/precompressDist.mjs [dist-dir] (after `expo export`)
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

import { ENCODING_SUFFIX } from "../../server/http/negotiate.ts";
import { CONTENT_HASHED } from "../../server/http/staticPaths.ts";

const COMPRESSIBLE = new Set([".js", ".css", ".json", ".svg", ".ttf", ".otf", ".html", ".txt"]);
const ENCODE = {
  br: (bytes) => brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } }),
  gzip: (bytes) => gzipSync(bytes, { level: 9 }),
};
const dist = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "dist"));

let files = 0;
let plain = 0;
const encoded = Object.fromEntries(Object.keys(ENCODING_SUFFIX).map((name) => [name, 0]));
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (CONTENT_HASHED.test(entry.name) && COMPRESSIBLE.has(path.extname(entry.name))) {
      const bytes = fs.readFileSync(full);
      files += 1;
      plain += bytes.length;
      for (const [name, suffix] of Object.entries(ENCODING_SUFFIX)) {
        const out = ENCODE[name](bytes);
        fs.writeFileSync(full + suffix, out);
        encoded[name] += out.length;
      }
    }
  }
}
if (!fs.existsSync(dist)) throw new Error(`No ${dist} to precompress — was expo export run?`);
const page = path.join(dist, "index.html");
const html = fs.readFileSync(page, "utf8");
const named = html.replace(/\/fonts\/([\w-]+)\.woff2/g, (font, name) => {
  const bytes = fs.readFileSync(path.join(dist, font));
  const hashed = `/fonts/${name}.${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}.woff2`;
  fs.writeFileSync(path.join(dist, hashed), bytes);
  return hashed;
});
if (named === html) throw new Error(`${page} names no font under /fonts/: nothing was hashed.`);
fs.writeFileSync(page, named);
walk(dist);
if (files === 0) throw new Error(`No content-hashed files under ${dist}: nothing was precompressed.`);
console.log(`Precompressed ${files} file(s) under ${dist}: ${plain} B plain, ${Object.entries(encoded).map(([n, b]) => `${b} B ${n}`).join(", ")}.`);
