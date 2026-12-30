import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { ACHIEVEMENTS } from "../../lib/achievements.ts";
import { LEADERBOARD, PREFIX } from "../../lib/device/gameCenterIds.ts";
import { appleCall, hashOf, planOf, run, type Call, type Put } from "../../scripts/store/gameCenter/setup.ts";
import { pictureOf } from "../../scripts/store/kit.ts";
import { loadWorkflow } from "../helpers/workflow.ts";

const APP = { bundleId: "com.metasito.murlan", appId: "1" };
const FIRST = PREFIX + ACHIEVEMENTS[0].id;

type Row = { type: string; id: string; attributes: Record<string, any>; relationships: Record<string, any> };

/** An App Store Connect that keeps what is posted to it. `writes` is every request that is not a read. */
function apple() {
  const rows: Row[] = [];
  const writes: string[] = [];
  const add = (type: string, attributes: Row["attributes"], relationships: Row["relationships"] = {}) => {
    const row = { type, id: `${type}-${rows.length}`, attributes, relationships };
    rows.push(row);
    return row;
  };
  add("bundleIds", { identifier: `${APP.bundleId}.other` });
  add("bundleIds", { identifier: APP.bundleId });
  rows.push({ type: "apps", id: APP.appId, attributes: { bundleId: APP.bundleId }, relationships: {} });
  add("appStoreVersions", { versionString: "1.0.0", appVersionState: "PREPARE_FOR_SUBMISSION" });

  const of = (type: string, relation?: string, id?: string) => rows.filter((r) => r.type === type && (!relation || r.relationships[relation]?.data?.id === id));
  const call: Call = async (method, url, body: any) => {
    const { pathname } = new URL(url, "https://apple.test");
    const [, , type, id, sub] = pathname.split("/");
    if (method !== "GET") writes.push(`${method} ${pathname}`);
    if (method === "PATCH") {
      assert.deepEqual(body.data.attributes, { uploaded: true });
      rows.find((r) => r.id === id)!.attributes.assetDeliveryState = { state: "COMPLETE" };
      return {};
    }
    if (method === "POST") {
      const { attributes = {}, relationships } = body.data;
      for (const { data } of Object.values<any>(relationships)) for (const { id: named } of [data].flat()) assert.ok(named === "${version}" || rows.some((r) => r.id === named), `${pathname} names ${named}, which is not there`);
      const made = add(type, { ...attributes }, relationships);
      const owner = { gameCenterLeaderboards: "Leaderboard", gameCenterAchievements: "Achievement" }[type];
      if (owner) add(`gameCenter${owner}Versions`, { version: 1, state: "PREPARE_FOR_SUBMISSION" }, { owner: { data: { id: made.id } } });
      if (type === "gameCenterAchievementImages") {
        const localization = rows.find((r) => r.id === relationships.localization.data.id)!;
        localization.relationships.image = { data: { id: made.id } };
        const half = Math.floor(attributes.fileSize / 2);
        made.attributes.assetDeliveryState = { state: "AWAITING_UPLOAD" };
        const uploadOperations = [{ offset: 0, length: half }, { offset: half, length: attributes.fileSize - half }].map((o) => ({ ...o, method: "PUT", url: "https://upload.test/?Signature=x" }));
        return { data: { ...made, attributes: { ...made.attributes, uploadOperations } } };
      }
      if (type === "reviewSubmissionItems") {
        const [version] = Object.entries<any>(relationships).filter(([name]) => name !== "reviewSubmission").map(([, { data }]) => data.id);
        rows.find((r) => r.id === version)!.attributes.state = "READY_FOR_REVIEW";
      }
      return { data: made };
    }
    switch (sub ?? type) {
      case "bundleIds": return { data: of("bundleIds") };
      case "bundleIdCapabilities": return { data: of("bundleIdCapabilities", "bundleId", id) };
      case "apps": return { data: rows.find((r) => r.id === id) };
      case "gameCenterDetail": return of("gameCenterDetails").length ? { data: of("gameCenterDetails")[0] } : null;
      case "gameCenterLeaderboardsV2": return { data: of("gameCenterLeaderboards") };
      // In pages, as Apple answers.
      case "gameCenterAchievementsV2": {
        const [every, from] = [of("gameCenterAchievements"), Number(new URL(url, "https://apple.test").searchParams.get("from"))];
        return { data: every.slice(from, from + 6), links: from + 6 < every.length ? { next: `https://apple.test${pathname}?from=${from + 6}` } : {} };
      }
      case "versions": return { data: rows.filter((r) => r.relationships.owner?.data.id === id) };
      case "localizations": {
        const data = rows.filter((r) => r.relationships.version?.data.id === id);
        return { data, included: rows.filter((r) => data.some((l) => l.relationships.image?.data.id === r.id)) };
      }
      case "appStoreVersions": return { data: of("appStoreVersions") };
      case "gameCenterAppVersion": return of("gameCenterAppVersions").length ? { data: of("gameCenterAppVersions")[0] } : null;
      case "reviewSubmissions": return { data: of("reviewSubmissions") };
    }
    throw new Error(`no such request: ${method} ${url}`);
  };
  let sent = 0;
  const put: Put = async (_, bytes) => void (sent += bytes.length);
  const go = async (apply: boolean, approved: string | null = null) => {
    const lines: string[] = [];
    const code = await run({ call, put, app: APP, apply, approved, say: (line) => lines.push(line) });
    return { code, log: lines.join("\n") };
  };
  const hash = async () => hashOf((await planOf(call, APP)).steps);
  /** A whole set-up, both plans approved. */
  const finished = async () => {
    for (let i = 0; i < 2; i++) assert.equal((await go(true, await hash())).code, 0);
    writes.length = 0;
  };
  return { rows, writes, call, go, hash, finished, sent: () => sent };
}

describe("the Apple setup", () => {
  test("a dry run on an empty account names everything and writes nothing", async () => {
    const at = apple();
    const { code, log } = await at.go(false);
    assert.equal(code, 0);
    assert.deepEqual(at.writes, []);
    for (const id of [LEADERBOARD, ...ACHIEVEMENTS.map((a) => PREFIX + a.id)]) assert.match(log, new RegExp(`missing  add ${id.replaceAll(".", "\\.")},`));
    assert.match(log, /dry run/);
    // 2 capabilities, the detail and the app's version; 11 things, 3 languages each, and 10 pictures in each language.
    assert.equal((await planOf(at.call, APP)).steps.length, 4 + 11 + 33 + 30);
  });

  test("approved, it is all made, then all attached, then nothing is left", async () => {
    const at = apple();
    assert.equal((await at.go(true, await at.hash())).code, 0);
    const pictures = at.rows.filter((r) => r.type === "gameCenterAchievementImages");
    assert.equal(pictures.length, 30);
    assert.equal(at.sent(), pictures.reduce((sum, p) => sum + p.attributes.fileSize, 0));

    const attach = await planOf(at.call, APP);
    assert.deepEqual([...new Set(attach.steps.map((s) => s.path))], ["/v1/reviewSubmissions", "/v1/reviewSubmissionItems"]);
    assert.equal(attach.steps.length, 12);
    assert.equal((await at.go(true, hashOf(attach.steps))).code, 0);

    at.writes.length = 0;
    const { code, log } = await at.go(true, null);
    assert.equal(code, 0);
    assert.match(log, /Nothing to add/);
    assert.deepEqual(at.writes, []);
    assert.ok(!at.rows.some((r) => r.attributes.submitted));
  });

  test("Sign in with Apple can be approved alone", async () => {
    const at = apple();
    const { steps } = await planOf(at.call, APP);
    assert.equal((await at.go(true, hashOf(steps.filter((s) => s.signIn)))).code, 0);
    assert.deepEqual(at.writes, ["POST /v1/bundleIdCapabilities"]);
    assert.equal(at.rows.find((r) => r.type === "bundleIdCapabilities")!.attributes.capabilityType, "APPLE_ID_AUTH");
  });

  test("nothing is sent without this plan's own hash", async () => {
    const at = apple();
    const approved = await at.hash();
    at.rows.find((r) => r.type === "appStoreVersions")!.id = "another-version";
    for (const hash of [approved, null, ""]) assert.equal((await at.go(true, hash)).code, 1);
    assert.equal((await at.go(false, await at.hash())).code, 0);
    assert.deepEqual(at.writes, []);
  });

  test("one achievement missing is the only one added", async () => {
    const at = apple();
    await at.finished();
    const gone = at.rows.findIndex((r) => r.attributes.vendorIdentifier === FIRST);
    at.rows.splice(gone, 1);
    const { steps } = await planOf(at.call, APP);
    assert.equal(steps.length, 7);
    assert.ok(steps.every((s) => s.say.includes(FIRST)));
  });

  test("a missing language is added while Apple lets its version change, and named after that", async () => {
    const at = apple();
    await at.finished();
    const version = at.rows.find((r) => r.relationships.owner?.data.id === at.rows.find((a) => a.attributes.vendorIdentifier === FIRST)!.id)!;
    at.rows.splice(at.rows.findIndex((r) => r.relationships.version?.data.id === version.id && r.attributes.locale === "it"), 1);
    version.attributes.state = "REJECTED";
    assert.deepEqual((await planOf(at.call, APP)).steps.map((s) => s.path), ["/v2/gameCenterAchievementLocalizations", "/v2/gameCenterAchievementImages"]);
    version.attributes.state = "LIVE";
    const plan = await planOf(at.call, APP);
    assert.deepEqual(plan.steps, []);
    assert.match(plan.notes.join(), /no it words, and its version is LIVE/);
  });

  test("what differs is named and left alone", async () => {
    const at = apple();
    await at.finished();
    const first = at.rows.find((r) => r.attributes.vendorIdentifier === FIRST)!;
    first.attributes.points = 50;
    at.rows.find((r) => r.type === "gameCenterLeaderboardLocalizations")!.attributes.name = "Other";
    at.rows.find((r) => r.type === "gameCenterAchievementImages")!.attributes.assetDeliveryState = { state: "FAILED" };
    const { log } = await at.go(true, null);
    assert.match(log, /points is 50, and the app expects 100/);
    assert.match(log, /name is "Other"/);
    assert.match(log, /did not arrive \(FAILED\)/);
    assert.deepEqual(at.writes, []);
  });
});

describe("the call to Apple", () => {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256", privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  const env = { ASC_KEY_ID: "KEY", ASC_ISSUER_ID: "ISSUER", ASC_PRIVATE_KEY: privateKey };
  const answering = (status: number, body: unknown, seen: RequestInit[] = []) =>
    appleCall(env, (async (_: unknown, init: RequestInit) => (seen.push(init), new Response(JSON.stringify(body), { status }))) as typeof fetch);

  test("signs as Apple asks, and takes a missing thing for none", async () => {
    const seen: RequestInit[] = [];
    assert.equal(await (await answering(404, {}, seen))("GET", "/v1/apps/1/gameCenterDetail"), null);
    const [header, claims] = (seen[0].headers as Record<string, string>).Authorization.slice("Bearer ".length).split(".").slice(0, 2).map((part) => JSON.parse(Buffer.from(part, "base64url").toString()));
    assert.deepEqual(header, { alg: "ES256", kid: "KEY", typ: "JWT" });
    assert.equal(claims.iss, "ISSUER");
    assert.equal(claims.aud, "appstoreconnect-v1");
    assert.equal(claims.exp - claims.iat, 300);
  });

  test("a refusal and a bad key say why without what they hold, and no other host gets the token", async () => {
    const refused = await answering(409, { errors: [{ code: "TAKEN", title: "No.", detail: "In use." }], url: "https://x/?Signature=secret" });
    await assert.rejects(refused("POST", "/v2/gameCenterAchievements", {}), (e: Error) => /HTTP 409\n {2}TAKEN: No\. In use\./.test(e.message) && !e.message.includes("secret"));
    await assert.rejects(appleCall({ ...env, ASC_PRIVATE_KEY: "hunter2" }), (e: Error) => /BEGIN line/.test(e.message) && !e.message.includes("hunter2"));
    await assert.rejects((await answering(200, {}))("GET", "https://elsewhere.test/v1/apps"), /not given the token/);
  });
});

test("every achievement has its picture: 1024 x 1024, without transparency", () => {
  const dir = path.resolve(import.meta.dirname, "../../scripts/store/gameCenter/images");
  assert.deepEqual(readdirSync(dir).sort(), ACHIEVEMENTS.map((a) => `${a.id}.jpg`).sort());
  for (const file of readdirSync(dir)) assert.deepEqual(pictureOf(readFileSync(path.join(dir, file))), { w: 1024, h: 1024, alpha: false });
});

test("the workflow can only read the repository, and applies only a push that changes the approval", () => {
  const workflow = loadWorkflow("apple-setup.yml");
  assert.deepEqual(workflow.permissions, { contents: "read" });
  assert.deepEqual(workflow.on, { push: { branches: ["claude/game-center-release-2"] } });
  const script = workflow.jobs.setup.steps!.at(-1)!.run!;
  assert.match(script, /diff --name-only HEAD\^ HEAD -- scripts\/store\/gameCenter\/approved-plan\)\n\[ -z "\$changed" \] \|\| apply=\(--apply\)/);
});
