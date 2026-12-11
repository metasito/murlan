#!/usr/bin/env node
// Writes `<file>.br` (quality 11) and `<file>.gz` beside every content-hashed,
// compressible file under dist/, for server/http/precompressed.ts to serve.
//
// Run with: node scripts/precompressDist.mjs [dist-dir] (after `expo export`)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const CONTENT_HASHED = /[.-][0-9a-f]{32}(@[0-9]+x)?\.[^.]+$/;
const COMPRESSIBLE = new Set([".js", ".css", ".json", ".svg", ".wasm", ".ttf", ".otf", ".html", ".txt"]);
const dist = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist"));

let files = 0;
let plain = 0;
let br = 0;
let gz = 0;
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (CONTENT_HASHED.test(entry.name) && COMPRESSIBLE.has(path.extname(entry.name))) {
      const bytes = fs.readFileSync(full);
      const b = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } });
      const g = gzipSync(bytes, { level: 9 });
      fs.writeFileSync(`${full}.br`, b);
      fs.writeFileSync(`${full}.gz`, g);
      files += 1;
      plain += bytes.length;
      br += b.length;
      gz += g.length;
    }
  }
}
if (fs.existsSync(dist)) walk(dist);
console.log(`Precompressed ${files} file(s) under ${dist}: ${plain} B plain, ${gz} B gzip, ${br} B brotli.`);
