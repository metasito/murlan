/**
 * Sets the app up for Sign in with Apple and Game Center through the App Store Connect API (README.md beside this):
 * `npm run store:game-center`. It prints the plan and its hash. `--apply` also carries the plan out, only if
 * `approved-plan` holds that hash. It adds what is missing, deletes nothing, and names what differs without touching it.
 * Endpoints and values: Apple's OpenAPI specification 4.6.1, read 2026-12-30.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { importPKCS8, SignJWT } from "jose";
import { ACHIEVEMENTS } from "../../../lib/achievements.ts";
import { LEADERBOARD, PREFIX } from "../../../lib/device/gameCenterIds.ts";
import { translate, type Locale, type TranslationKey } from "../../../shared/i18n.ts";
import { LISTED } from "../kit.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const API = "https://api.appstoreconnect.apple.com";
const SECRETS = ["ASC_KEY_ID", "ASC_ISSUER_ID", "ASC_PRIVATE_KEY"] as const;

interface Resource {
  type: string;
  id: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<string, { data?: { id: string } | { id: string }[] | null }>;
}
interface Answer {
  data?: Resource | Resource[] | null;
  included?: Resource[];
  links?: { next?: string };
}
interface UploadOperation {
  method: string;
  url: string;
  length: number;
  offset: number;
  requestHeaders?: { name: string; value: string }[];
}
/** Answers null where there is nothing yet: a GET's 404. */
export type Call = (method: string, url: string, body?: unknown) => Promise<Answer | null>;
export type Put = (operation: UploadOperation, bytes: Buffer) => Promise<void>;
interface App {
  bundleId: string;
  appId: string;
}

/** One POST. `new:<name>` in a body stands for the id of what an earlier step made. */
interface Step {
  say: string;
  path: string;
  body: { data: unknown; included?: unknown[] };
  /** What later steps call it, and `<as>/version` its first version. */
  as?: string;
  /** Its digest, so that another picture is another plan. */
  picture?: { id: string; sha256: string };
  /** Needs nothing of Game Center, so it can be approved without it. */
  signIn?: true;
}
export interface Plan {
  steps: Step[];
  /** What only a person can settle. */
  notes: string[];
  there: string[];
}

const pictureOf = (id: string) => readFileSync(path.join(HERE, "images", `${id}.jpg`));
const sha256 = (of: string | Buffer) => createHash("sha256").update(of).digest("hex");
const said = (locale: string, key: string) => translate(locale.slice(0, 2) as Locale, key as TranslationKey);

interface Wanted {
  kind: "Leaderboard" | "Achievement";
  id: string;
  name: string;
  settings: Record<string, unknown>;
  words: (locale: string) => Record<string, string>;
  picture?: string;
}
const WANTED: Wanted[] = [
  {
    kind: "Leaderboard",
    id: LEADERBOARD,
    name: said("en", "ladder.title"),
    settings: { defaultFormatter: "INTEGER", submissionType: "MOST_RECENT_SCORE", scoreSortType: "DESC" },
    words: (locale) => ({ name: said(locale, "ladder.title") }),
  },
  ...ACHIEVEMENTS.map(
    ({ id, nameKey, descKey }): Wanted => ({
      kind: "Achievement",
      id: PREFIX + id,
      name: said("en", nameKey),
      settings: { points: 100, showBeforeEarned: true, repeatable: false },
      words: (locale) => ({ name: said(locale, nameKey), beforeEarnedDescription: said(locale, descKey), afterEarnedDescription: said(locale, descKey) }),
      picture: id,
    })
  ),
];

/** The states in which Apple lets a version's words and pictures change. */
const OPEN = ["PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED"];
const OPEN_APP = [...OPEN, "METADATA_REJECTED", "INVALID_BINARY"];

const link = (type: string, id: string) => ({ data: { type, id } });

async function all(call: Call, url: string): Promise<{ data: Resource[]; included: Resource[] }> {
  const found = { data: [] as Resource[], included: [] as Resource[] };
  for (let next: string | undefined = url; next; ) {
    const page: Answer | null = await call("GET", next);
    if (!page) throw new Error(`Apple has nothing at ${url}`);
    found.data.push(...((page.data ?? []) as Resource[]));
    found.included.push(...(page.included ?? []));
    next = page.links?.next;
  }
  return found;
}
const one = async (call: Call, url: string) => ((await call("GET", url))?.data ?? null) as Resource | null;

/** What to send so that App Store Connect holds what the app expects. It only reads. */
export async function planOf(call: Call, app: App): Promise<Plan> {
  const plan: Plan = { steps: [], notes: [], there: [] };
  const { steps, notes, there } = plan;

  const bundle = (await all(call, `/v1/bundleIds?filter[identifier]=${app.bundleId}&limit=200`)).data.find((b) => b.attributes?.identifier === app.bundleId);
  if (!bundle) notes.push(`the App ID ${app.bundleId} is not registered, or this key may not see it`);
  else {
    const on = (await all(call, `/v1/bundleIds/${bundle.id}/bundleIdCapabilities?limit=200`)).data.map((c) => c.attributes?.capabilityType);
    const capability = (name: string, attributes: { capabilityType: string; settings?: unknown[] }, signIn?: true) => {
      if (on.includes(attributes.capabilityType)) there.push(`${name} for the App ID`);
      else {
        steps.push({
          say: `turn on ${name} for the App ID ${app.bundleId}`,
          path: "/v1/bundleIdCapabilities",
          body: { data: { type: "bundleIdCapabilities", attributes, relationships: { bundleId: link("bundleIds", bundle.id) } } },
          signIn,
        });
      }
    };
    capability("Sign in with Apple", { capabilityType: "APPLE_ID_AUTH", settings: [{ key: "APPLE_ID_AUTH_APP_CONSENT", options: [{ key: "PRIMARY_APP_CONSENT" }] }] }, true);
    capability("Game Center", { capabilityType: "GAME_CENTER" });
  }

  if ((await one(call, `/v1/apps/${app.appId}`))?.attributes?.bundleId !== app.bundleId) {
    notes.push(`the app ${app.appId} of eas.json is not ${app.bundleId}, or this key may not see it: nothing of its Game Center is planned`);
    return plan;
  }

  const detail = await one(call, `/v1/apps/${app.appId}/gameCenterDetail`);
  if (detail) there.push("Game Center for the app");
  else steps.push({ say: "turn on Game Center for the app", path: "/v1/gameCenterDetails", as: "detail", body: { data: { type: "gameCenterDetails", relationships: { app: link("apps", app.appId) } } } });

  /** What can go to review as it stands, by its version's id. */
  const complete: { want: Wanted; version: string }[] = [];
  const existing = detail
    ? [...(await all(call, `/v1/gameCenterDetails/${detail.id}/gameCenterLeaderboardsV2?limit=200`)).data, ...(await all(call, `/v1/gameCenterDetails/${detail.id}/gameCenterAchievementsV2?limit=200`)).data]
    : [];
  for (const want of WANTED) {
    const version = await plannedFor(call, want, { detail: detail?.id ?? "new:detail", existing }, plan);
    if (version) complete.push({ want, version });
  }

  const coming = (await all(call, `/v1/apps/${app.appId}/appStoreVersions?filter[platform]=IOS&limit=200`)).data.find((v) => OPEN_APP.includes(String(v.attributes?.appVersionState)));
  if (!coming) {
    notes.push("no iOS version of the app is being prepared, so nothing is attached to one");
    return plan;
  }
  const version = `the app's version ${coming.attributes?.versionString}`;
  const enabled = await one(call, `/v1/appStoreVersions/${coming.id}/gameCenterAppVersion`);
  if (!enabled) steps.push({ say: `turn on Game Center for ${version}`, path: "/v1/gameCenterAppVersions", body: { data: { type: "gameCenterAppVersions", relationships: { appStoreVersion: link("appStoreVersions", coming.id) } } } });
  else if (enabled.attributes?.enabled === false) notes.push(`Game Center is switched off for ${version}: tick its box on the version's page`);
  else there.push(`Game Center for ${version}`);

  // They are reviewed as items of the submission the app's version is in, and Apple reads a picture for a while
  // after its upload: only what is finished can join, so all of them do once nothing else is left to add.
  if (complete.length === 0) return plan;
  if (steps.some((step) => !step.signIn)) {
    notes.push("the leaderboard and the achievements join the draft submission in a later plan, once everything else is there");
    return plan;
  }
  const draft = (await all(call, `/v1/apps/${app.appId}/reviewSubmissions?filter[platform]=IOS&filter[state]=READY_FOR_REVIEW&limit=200`)).data[0];
  if (!draft) steps.push({ say: "start a draft submission, without sending it to review", path: "/v1/reviewSubmissions", as: "draft", body: { data: { type: "reviewSubmissions", attributes: { platform: "IOS" }, relationships: { app: link("apps", app.appId) } } } });
  for (const { want, version: id } of complete) {
    steps.push({
      say: `put ${want.id} in the draft submission`,
      path: "/v1/reviewSubmissionItems",
      body: { data: { type: "reviewSubmissionItems", relationships: { reviewSubmission: link("reviewSubmissions", draft?.id ?? "new:draft"), [`gameCenter${want.kind}Version`]: link(`gameCenter${want.kind}Versions`, id) } } },
    });
  }
  return plan;
}

/** Adds what `want` lacks to the plan. Answers its version when that is complete and not yet in a submission. */
async function plannedFor(call: Call, want: Wanted, { detail, existing }: { detail: string; existing: Resource[] }, { steps, notes, there }: Plan): Promise<string | null> {
  const [type, versionType, wordsType] = ["s", "Versions", "Localizations"].map((end) => `gameCenter${want.kind}${end}`);
  const addPicture = (locale: string, localization: string) => {
    if (!want.picture) return;
    const bytes = pictureOf(want.picture);
    steps.push({
      say: `${want.id}: its ${locale} picture`,
      path: "/v2/gameCenterAchievementImages",
      picture: { id: want.picture, sha256: sha256(bytes) },
      body: { data: { type: "gameCenterAchievementImages", attributes: { fileSize: bytes.length, fileName: `${want.picture}.jpg` }, relationships: { localization: link(wordsType, localization) } } },
    });
  };
  const addWords = (locale: string, version: string) => {
    const words = want.words(locale);
    const as = `${want.id}/${locale}`;
    steps.push({
      say: `${want.id}: its ${locale} words, "${[...new Set(Object.values(words))].join('", "')}"`,
      path: `/v2/${wordsType}`,
      as,
      body: { data: { type: wordsType, attributes: { locale, ...words }, relationships: { version: link(versionType, version) } } },
    });
    addPicture(locale, `new:${as}`);
  };

  const had = existing.find((r) => r.type === type && r.attributes?.vendorIdentifier === want.id);
  if (!had) {
    // Apple takes the first version in the same request, under an id of the sender's.
    const first = { type: versionType, id: "${version}" };
    steps.push({
      say: `add ${want.id}, "${want.name}": ${Object.entries(want.settings).map(([k, v]) => `${k} ${v}`).join(", ")}`,
      path: `/v2/${type}`,
      as: want.id,
      body: { data: { type, attributes: { referenceName: want.name, vendorIdentifier: want.id, ...want.settings }, relationships: { gameCenterDetail: link("gameCenterDetails", detail), versions: { data: [first] } } }, included: [first] },
    });
    for (const locale of LISTED) addWords(locale, `new:${want.id}/version`);
    return null;
  }

  const [stepsBefore, notesBefore] = [steps.length, notes.length];
  const compare = (what: string, is: unknown, should: unknown) => {
    if (is !== should) notes.push(`${want.id}: ${what} is ${JSON.stringify(is)}, and the app expects ${JSON.stringify(should)}`);
  };
  for (const [setting, value] of Object.entries(want.settings)) compare(setting, had.attributes?.[setting], value);
  if (had.attributes?.archived) notes.push(`${want.id} is archived`);
  const version = (await all(call, `/v2/${type}/${had.id}/versions?limit=200`)).data.sort((a, b) => Number(b.attributes?.version) - Number(a.attributes?.version))[0];
  if (!version) throw new Error(`${want.id} has no version`);
  const state = String(version.attributes?.state);
  const lacks = (what: string, add: () => void) => {
    if (OPEN.includes(state)) add();
    else notes.push(`${want.id} has no ${what}, and its version is ${state}: start a new version of it in App Store Connect`);
  };
  const words = await all(call, `/v2/${versionType}/${version.id}/localizations?include=image&limit=200`);
  for (const locale of LISTED) {
    const got = words.data.find((l) => l.attributes?.locale === locale);
    if (!got) {
      lacks(`${locale} words`, () => addWords(locale, version.id));
      continue;
    }
    for (const [field, value] of Object.entries(want.words(locale))) compare(`${locale} ${field}`, got.attributes?.[field], value);
    if (!want.picture) continue;
    const image = got.relationships?.image?.data as { id: string } | null | undefined;
    if (!image) {
      lacks(`${locale} picture`, () => addPicture(locale, got.id));
      continue;
    }
    const picture = words.included.find((i) => i.id === image.id)?.attributes;
    const delivery = (picture?.assetDeliveryState as { state?: string } | undefined)?.state;
    if (delivery === "COMPLETE") compare(`the size of its ${locale} picture`, picture?.fileSize, pictureOf(want.picture).length);
    else if (delivery === "UPLOAD_COMPLETE") notes.push(`${want.id}: Apple is still reading its ${locale} picture: run this again in some minutes`);
    else notes.push(`${want.id}: its ${locale} picture did not arrive (${delivery}): remove that picture in App Store Connect, then run this again`);
  }
  if (steps.length > stepsBefore || notes.length > notesBefore) return null;
  there.push(`${want.id} (${state})`);
  return OPEN.includes(state) ? version.id : null;
}

export const hashOf = (steps: Step[]) => sha256(JSON.stringify(steps));

/** Sends the steps in order, and stops at the first one refused. */
async function carryOut(steps: Step[], call: Call, put: Put, say: (line: string) => void): Promise<void> {
  const made = new Map<string, string>();
  for (const [i, step] of steps.entries()) {
    const body = JSON.parse(JSON.stringify(step.body), (key, value) => {
      if (key !== "id" || !value.startsWith("new:")) return value;
      const id = made.get(value.slice(4));
      if (!id) throw new Error(`nothing made ${value} before "${step.say}"`);
      return id;
    });
    const answer = (await call("POST", step.path, body))?.data as Resource | undefined;
    if (!answer?.id) throw new Error(`Apple answered "${step.say}" without an id`);
    if (step.as) made.set(step.as, answer.id);
    if (step.body.included) {
      const [version] = (await all(call, `${step.path}/${answer.id}/versions?limit=200`)).data;
      if (!version) throw new Error(`Apple made ${step.as} without a version`);
      made.set(`${step.as}/version`, version.id);
    }
    if (step.picture) {
      const bytes = pictureOf(step.picture.id);
      const operations = answer.attributes?.uploadOperations as UploadOperation[] | undefined;
      if (!operations?.length) throw new Error(`Apple gave no address to send ${step.picture.id}.jpg to`);
      for (const operation of operations) await put(operation, bytes.subarray(operation.offset, operation.offset + operation.length));
      await call("PATCH", `${step.path}/${answer.id}`, { data: { type: answer.type, id: answer.id, attributes: { uploaded: true } } });
    }
    say(`done ${i + 1}/${steps.length}: ${step.say}`);
  }
}

/** Prints the plan, and carries out all of it, or its Sign in with Apple part, if `apply` and `approved` is that one's hash. Answers the exit code. */
export async function run({ call, put, app, apply, approved, say }: { call: Call; put: Put; app: App; apply: boolean; approved: string | null; say: (line: string) => void }): Promise<number> {
  const { steps, notes, there } = await planOf(call, app);
  for (const line of there) say(`there    ${line}`);
  for (const step of steps) say(`missing  ${step.say}`);
  for (const note of notes) say(`look at  ${note}`);
  if (steps.length === 0) {
    say("\nNothing to add.");
    return 0;
  }
  const signIn = steps.filter((step) => step.signIn);
  const choices = signIn.length > 0 && signIn.length < steps.length ? [signIn, steps] : [steps];
  say("");
  for (const choice of choices) say(`${hashOf(choice)}  ${choice === signIn ? "Sign in with Apple alone" : `everything missing, ${steps.length} in all`}`);
  if (!apply) {
    say("Nothing was sent to Apple: this was a dry run.");
    return 0;
  }
  const chosen = choices.find((choice) => hashOf(choice) === approved);
  if (!chosen) {
    say(`Nothing was sent to Apple: approved-plan holds ${approved ? "the hash of another plan" : "no hash"}. Read the plan above, then approve this one.`);
    return 1;
  }
  await carryOut(chosen, call, put, say);
  return 0;
}

export async function appleCall(env: Partial<Record<(typeof SECRETS)[number], string>>, send: typeof fetch = fetch): Promise<Call> {
  const [keyId, issuer, pem] = SECRETS.map((name) => env[name]!.trim());
  const key = await importPKCS8(pem, "ES256").catch(() => {
    throw new Error("ASC_PRIVATE_KEY is not the whole text of a .p8 file, from its BEGIN line to its END line");
  });
  return async (method, url, body) => {
    const target = new URL(url, API);
    if (target.origin !== API) throw new Error(`Apple's next page is at ${target.origin}, which is not given the token`);
    const token = await new SignJWT()
      .setProtectedHeader({ alg: "ES256", kid: keyId, typ: "JWT" })
      .setIssuer(issuer)
      .setIssuedAt()
      .setExpirationTime("5m")
      .setAudience("appstoreconnect-v1")
      .sign(key);
    const response = await send(target, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (method === "GET" && response.status === 404) return null;
    const answer = (await response.json().catch(() => ({}))) as Answer & { errors?: { code: string; title: string; detail: string }[] };
    // Only the errors' own words: the rest of an answer can hold signed upload addresses.
    if (!response.ok) throw new Error([`Apple refused ${method} ${target.pathname}: HTTP ${response.status}`, ...(answer.errors ?? []).map((e) => `  ${e.code}: ${e.title} ${e.detail}`)].join("\n"));
    return answer;
  };
}

const upload: Put = async ({ method, url, requestHeaders = [] }, bytes) => {
  const response = await fetch(url, { method, headers: requestHeaders.map(({ name, value }): [string, string] => [name, value]), body: new Uint8Array(bytes) });
  if (!response.ok) throw new Error(`Apple refused the bytes of a picture: HTTP ${response.status}`);
};

async function main(): Promise<number> {
  const { values: flags } = parseArgs({ options: { apply: { type: "boolean", default: false } } });
  const missing = SECRETS.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) {
    console.log(`Nothing was done. Not set: ${missing.join(", ")} (scripts/store/gameCenter/README.md).`);
    return 0;
  }
  const json = (file: string) => JSON.parse(readFileSync(path.join(ROOT, file), "utf8"));
  const approval = path.join(HERE, "approved-plan");
  return run({
    call: await appleCall(process.env as Parameters<typeof appleCall>[0]),
    put: upload,
    app: { bundleId: json("app.json").expo.ios.bundleIdentifier, appId: json("eas.json").submit.production.ios.ascAppId },
    apply: flags.apply,
    approved: existsSync(approval) ? readFileSync(approval, "utf8").trim() : null,
    say: (line) => console.log(line),
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
