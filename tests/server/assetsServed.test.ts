// tests/server/assetsServed.test.ts — what the /assets mount answers.
//
// Web fetches its pictures, sounds and music as Metro's content-hashed files
// out of dist/ (musicTracks.web.ts resolves the WebM twin); the FLAC loops are
// the native encode and are never over the wire (assets/music/README.md), and
// the READMEs and licence text under assets/ are for the repository, not a
// player. Those stay unserved even though the mount still answers the rest of
// the tree, and a hashed file must still fall through the mount to dist/.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { brotliCompressSync, brotliDecompressSync } from "node:zlib";
import { servedWebBuild } from "../helpers/served.ts";

const HASH = "0123456789abcdef0123456789abcdef";
const CLOTH = Buffer.from("the cloth picture, as Metro exported it".repeat(50));
const HASHED_CLOTH = `/assets/images/table/cloth_verde.${HASH}.webp`;
let site: Awaited<ReturnType<typeof servedWebBuild>>;

before(async () => {
  site = await servedWebBuild(
    {
      "dist/index.html": "<!doctype html><title>shell</title>",
      [`dist${HASHED_CLOTH}`]: CLOTH,
      [`dist${HASHED_CLOTH}.br`]: brotliCompressSync(CLOTH),
      "assets/images/table/cloth_verde.webp": CLOTH,
      "assets/music/native/menu.flac": "the native loop",
      "assets/music/README.md": "how the music is made",
      "assets/fonts/SpecialGothic.OFL.txt": "the font licence",
    },
    { compress: true }
  );
});

after(() => site.close());

for (const pathname of [
  "/assets/music/native/menu.flac",
  "/assets/music/native/menu%2eflac",
  "/assets/music/README.md",
  "/assets/fonts/SpecialGothic.OFL.txt",
]) {
  test(`${pathname} is not served`, async () => {
    const res = await site.request(pathname);
    assert.equal(res.status, 404, `${pathname} answered ${res.status} with ${res.body.length} bytes`);
  });
}

test("a content-hashed picture web fetches is served from dist/, brotli and immutable", async () => {
  const res = await site.request(HASHED_CLOTH, { headers: { "accept-encoding": "gzip, deflate, br" } });
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-encoding"], "br");
  assert.equal(res.headers["cache-control"], "public, max-age=31536000, immutable");
  assert.deepEqual(brotliDecompressSync(res.body), CLOTH);
});

test("the rest of the assets tree still answers as it did", async () => {
  const res = await site.request("/assets/images/table/cloth_verde.webp");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, CLOTH);
});
