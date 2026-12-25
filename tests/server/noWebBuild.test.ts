import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { servedWebBuild } from "../helpers/served.ts";

const PLATFORMS = ["ios", "android"];
const PLANTED = '{"planted":"a static-build manifest"}';
const repoRoot = path.resolve(import.meta.dirname, "..", "..");
let site: Awaited<ReturnType<typeof servedWebBuild>>;

// Manifests where the retired static deployment put them, so a route that
// still serves them has something to serve, at mount or on a request.
before(async () => {
  site = await servedWebBuild(Object.fromEntries(PLATFORMS.map((platform) => [`static-build/${platform}/manifest.json`, PLANTED])));
  process.chdir(site.root);
});

after(async () => {
  process.chdir(repoRoot);
  await site.close();
});

test("with no web build, / says the web build is missing", async () => {
  const res = await site.request("/");
  assert.equal(res.status, 503);
  assert.match(String(res.headers["content-type"]), /^text\/plain/);
  assert.match(String(res.body), /web build/i);
});

for (const platform of PLATFORMS) {
  test(`an expo-platform: ${platform} request gets no manifest`, async () => {
    for (const route of ["/", "/manifest"]) {
      const res = await site.request(route, { headers: { "expo-platform": platform } });
      assert.notEqual(String(res.body), PLANTED, `${route} served the planted manifest`);
      assert.ok(res.status >= 400, `${route} answered ${res.status}`);
    }
  });

  test(`static-build/${platform} is not served`, async () => {
    const res = await site.request(`/${platform}/manifest.json`);
    assert.notEqual(String(res.body), PLANTED);
    assert.equal(res.status, 404);
  });
}
