/**
 * `npm run store:feedback`: what TestFlight testers sent, screenshots and crash reports, newest first. Each goes
 * into its own folder under `diagnostics/testflight/`, which git ignores; one already there is not fetched again.
 * It only reads. The key's three settings: store/app-store-connect.md § Reading testers' feedback.
 *
 * Endpoints: https://developer.apple.com/documentation/appstoreconnectapi/beta-feedback-screenshot-submissions
 */
import { createPrivateKey, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { printable } from "../ios-device.mjs";
import { isInvokedDirectly } from "../lib/entry.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const API = "https://api.appstoreconnect.apple.com";
/** Apple refuses a token meant to live longer than 20 minutes. */
const TOKEN_S = 15 * 60;
const FETCH_MS = 60_000;
const COMMENT_MAX = 2000;

type Key = { id: string; issuer?: string; pem: string };
type Submission = {
  id: string;
  attributes: { createdDate: string; comment?: string; deviceModel?: string; osVersion?: string; screenshots?: { url: string }[] };
  relationships?: { build?: { data?: { id: string } | null } };
};
type Page = { data: Submission[]; included?: { type: string; id: string; attributes?: { version?: string } }[]; links: { next?: string } };
type Kind = "screenshot" | "crash";

/** An individual key has no issuer, and names its user instead. */
export function token({ id, issuer, pem }: Key, now = Date.now()): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const iat = Math.floor(now / 1000);
  const body = `${part({ alg: "ES256", kid: id, typ: "JWT" })}.${part({ ...(issuer ? { iss: issuer } : { sub: "user" }), iat, exp: iat + TOKEN_S, aud: "appstoreconnect-v1" })}`;
  return `${body}.${sign("sha256", Buffer.from(body), { key: createPrivateKey(pem), dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

/** Where the key's file is. Refuses one inside the checkout, where a commit could take it. */
export function keyFile(env: Record<string, string | undefined>, root = ROOT, home = os.homedir()): string {
  if (!env.ASC_KEY_ID) throw new Error("ASC_KEY_ID is not set: store/app-store-connect.md § Reading testers' feedback says how");
  const file = path.resolve(env.ASC_KEY_PATH || path.join(home, ".appstoreconnect", "private_keys", `AuthKey_${env.ASC_KEY_ID}.p8`));
  const inside = path.relative(root, file);
  if (!inside.startsWith("..") && !path.isAbsolute(inside)) throw new Error("the key's file is inside this repository: move it out, so that it can never be committed");
  return file;
}

/** The first page's address. Left out on purpose: the tester's name and email. */
export function listUrl(app: string, kind: Kind): string {
  const type = kind === "crash" ? "betaFeedbackCrashSubmissions" : "betaFeedbackScreenshotSubmissions";
  const url = new URL(`${API}/v1/apps/${app}/${type}`);
  url.searchParams.set("sort", "-createdDate");
  url.searchParams.set("limit", "200");
  url.searchParams.set("include", "build");
  url.searchParams.set("fields[builds]", "version");
  url.searchParams.set(`fields[${type}]`, `createdDate,comment,deviceModel,osVersion,locale,appUptimeInMilliseconds,build${kind === "screenshot" ? ",screenshots" : ""}`);
  return url.href;
}

/** Downloads what `out` does not hold yet and returns a line for each submission. */
export async function readFeedback({ app, bearer, out, fetchFn = fetch }: { app: string; bearer: string; out: string; fetchFn?: typeof fetch }): Promise<string[]> {
  const get = async (url: string) => {
    if (new URL(url).origin !== API) throw new Error("App Store Connect pointed to another address, which must not see the key's token");
    const res = await fetchFn(url, { headers: { Authorization: `Bearer ${bearer}` }, redirect: "error", signal: AbortSignal.timeout(FETCH_MS) });
    if (res.status === 401) throw new Error("Apple refused the key (401): check ASC_KEY_ID, ASC_ISSUER_ID and this PC's clock");
    if (res.status === 403) throw new Error("the key may not read feedback (403): it needs the Developer, App Manager or Admin role");
    return res;
  };
  const json = async (url: string) => {
    const res = await get(url);
    if (!res.ok) throw new Error(`App Store Connect answered ${res.status}`);
    return res.json();
  };

  const lines: { at: string; text: string }[] = [];
  for (const kind of ["screenshot", "crash"] as const) {
    for (let next: string | undefined = listUrl(app, kind); next; ) {
      const page = (await json(next)) as Page;
      for (const { id, attributes, relationships } of page.data) {
        const { screenshots = [], ...said } = attributes;
        const build = page.included?.find((i) => i.type === "builds" && i.id === relationships?.build?.data?.id)?.attributes?.version;
        const folder = path.join(out, `${kind}-${said.createdDate.slice(0, 10)}-${id}`.replace(/[^\w-]/g, "_"));
        const record = path.join(folder, "feedback.json");
        if (!existsSync(record)) {
          mkdirSync(folder, { recursive: true });
          for (const [i, { url }] of screenshots.entries()) {
            // The address carries its own permission, and is not always Apple's API: no token goes there.
            const res = await fetchFn(url, { signal: AbortSignal.timeout(FETCH_MS) });
            if (!res.ok) throw new Error(`a screenshot could not be downloaded (${res.status})`);
            writeFileSync(path.join(folder, `${i + 1}.${res.headers.get("content-type")?.includes("png") ? "png" : "jpg"}`), Buffer.from(await res.arrayBuffer()));
          }
          if (kind === "crash") {
            const res = await get(`${API}/v1/betaFeedbackCrashSubmissions/${encodeURIComponent(id)}/crashLog`);
            if (!res.ok && res.status !== 404) throw new Error(`a crash log could not be downloaded (${res.status})`);
            if (res.ok) writeFileSync(path.join(folder, "crash.txt"), (await res.json()).data.attributes.logText ?? "");
          }
          // Last: it is what marks the folder as whole.
          writeFileSync(record, `${JSON.stringify({ kind, id, build, ...said }, null, 2)}\n`);
        }
        const text = [said.createdDate, kind, `build ${build ?? "?"}`, said.deviceModel, `iOS ${said.osVersion ?? "?"}`, said.comment?.replace(/\s+/g, " ") || "(no comment)", folder];
        lines.push({ at: said.createdDate, text: printable(text.join(" | "), COMMENT_MAX) });
      }
      next = page.links.next;
    }
  }
  return lines.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map((l) => l.text);
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  try {
    const file = keyFile(process.env);
    if (!existsSync(file)) throw new Error(`there is no key at ${file}`);
    const bearer = token({ id: process.env.ASC_KEY_ID!, issuer: process.env.ASC_ISSUER_ID, pem: readFileSync(file, "utf8") });
    const app = JSON.parse(readFileSync(path.join(ROOT, "eas.json"), "utf8")).submit.production.ios.ascAppId;
    const lines = await readFeedback({ app, bearer, out: path.join(ROOT, "diagnostics", "testflight") });
    console.log(lines.join("\n") || "No tester has sent feedback yet.");
  } catch (error) {
    console.error(`✖ ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
