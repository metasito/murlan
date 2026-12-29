import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { servedWebBuild } from "../helpers/served.ts";
import appJson from "../../app.json" with { type: "json" };
import { GAME_URL } from "../../scripts/store/siteHome.ts";

const SHELL = "<!doctype html><title>the SPA shell</title>";
const AASA = "/.well-known/apple-app-site-association";
const ASSETLINKS = "/.well-known/assetlinks.json";
const CERT = "AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89";
let sites: Record<"web" | "bare", Awaited<ReturnType<typeof servedWebBuild>>>;

before(async () => {
  sites = { web: await servedWebBuild({ "dist/index.html": SHELL }), bare: await servedWebBuild({}) };
});

afterEach(() => {
  delete process.env.APPLE_TEAM_ID;
  delete process.env.ANDROID_CERT_SHA256;
});

after(async () => {
  await Promise.all(Object.values(sites).map((site) => site.close()));
});

async function get(site: "web" | "bare", target: string) {
  const { status, headers, body } = await sites[site].request(target);
  return { status, type: headers["content-type"] ?? "", body: String(body) };
}

test("both phones open join links of the host the game is played on", () => {
  const { host } = new URL(GAME_URL);
  assert.deepEqual(appJson.expo.ios.associatedDomains, [`applinks:${host}`]);
  assert.deepEqual(appJson.expo.android.intentFilters.map((f) => [f.autoVerify, f.data[0]!.host, f.data[0]!.pathPrefix]), [[true, host, "/join/"]]);
});

test("the fixture's SPA shell answers an unknown path, so a fall-through would show", async () => {
  const res = await get("web", "/join/ABCDEF");
  assert.equal(res.status, 200);
  assert.equal(res.body, SHELL);
});

for (const [label, site] of [["with a web build", "web"], ["without a web build", "bare"]] as const) {
  test(`${label}, both files answer 404 while their env value is unset`, async () => {
    for (const target of [AASA, ASSETLINKS]) {
      const res = await get(site, target);
      assert.equal(res.status, 404, target);
      assert.notEqual(res.body, SHELL, target);
    }
  });

  test(`${label}, the apple-app-site-association names the team's app and /join/*`, async () => {
    process.env.APPLE_TEAM_ID = "TEAM123456";
    const res = await get(site, AASA);
    assert.equal(res.status, 200);
    assert.match(res.type, /^application\/json/);
    assert.deepEqual(JSON.parse(res.body), {
      applinks: {
        details: [{ appIDs: [`TEAM123456.${appJson.expo.ios.bundleIdentifier}`], components: [{ "/": "/join/*" }] }],
      },
    });
  });

  test(`${label}, assetlinks.json delegates handle_all_urls to the package's certificate`, async () => {
    process.env.ANDROID_CERT_SHA256 = CERT;
    const res = await get(site, ASSETLINKS);
    assert.equal(res.status, 200);
    assert.match(res.type, /^application\/json/);
    assert.deepEqual(JSON.parse(res.body), [
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: { namespace: "android_app", package_name: appJson.expo.android.package, sha256_cert_fingerprints: [CERT] },
      },
    ]);
  });
}
