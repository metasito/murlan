// tests/tooling/privacyManifest.test.ts — app.json declares every required-reason API its native modules do,
// and the data the App Store's privacy answers declare.
// Apple does not read every manifest inside a static pod, so the app's own has to repeat them
// (https://docs.expo.dev/guides/apple-privacy/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const { NSPrivacyAccessedAPITypes: declared, NSPrivacyCollectedDataTypes: collected } = JSON.parse(readFileSync(path.join(root, "app.json"), "utf8")).expo.ios.privacyManifests;

/** `<category> <reason>` for each reason a manifest gives. */
function reasonsIn(plist: string): string[] {
  return [...plist.matchAll(/<string>(NSPrivacyAccessedAPICategory\w+)<\/string>|<string>([0-9A-F]{4}\.\d)<\/string>/g)].reduce<{ category: string; found: string[] }>(
    (all, [, category, reason]) => (category ? { ...all, category } : { ...all, found: [...all.found, `${all.category} ${reason}`] }),
    { category: "", found: [] }
  ).found;
}

test("the app's privacy manifest repeats every reason its modules give", () => {
  const manifests = globSync("node_modules/{*,@*/*}/{ios,React,ReactCommon,third-party-podspecs}/**/PrivacyInfo.xcprivacy", { cwd: root });
  assert.ok(manifests.some((file) => file.includes("expo-file-system")), "the scan found no Expo manifest");
  const own = new Set(declared.flatMap((api: Record<string, any>) => api.NSPrivacyAccessedAPITypeReasons.map((reason: string) => `${api.NSPrivacyAccessedAPIType} ${reason}`)));
  const missing = manifests.flatMap((file) => reasonsIn(readFileSync(path.join(root, file), "utf8")).filter((reason) => !own.has(reason)).map((reason) => `${file}: ${reason}`));
  assert.deepEqual(missing, []);
});

test("the app's privacy manifest collects what store/STORE-LISTING.md answers App Store Connect", () => {
  const answers = readFileSync(path.join(root, "store/STORE-LISTING.md"), "utf8").split(/^## /m).find((part) => part.startsWith("3. Apple App Privacy"));
  const name = (words: string) => words.replace(/^.*: /, "").replaceAll(" ", "");
  const yes = (cell: string) => cell.replaceAll("*", "") === "Yes";
  const answered = [...answers!.matchAll(/^\| ([^|]+) \| Yes \| ([^|]+) \| ([^|]+) \| ([^|]+) \|/gm)].map(([, type, linked, tracking, purposes]) => ({
    NSPrivacyCollectedDataType: `NSPrivacyCollectedDataType${name(type)}`,
    NSPrivacyCollectedDataTypeLinked: yes(linked),
    NSPrivacyCollectedDataTypeTracking: yes(tracking),
    NSPrivacyCollectedDataTypePurposes: purposes.split(", ").map((purpose) => `NSPrivacyCollectedDataTypePurpose${name(purpose)}`),
  }));
  assert.ok(answered.length > 0, "the scan found no answer");
  assert.deepEqual(collected, answered);
});
