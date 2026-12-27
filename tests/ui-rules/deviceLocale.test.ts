// A web page reads its preferred languages from the navigator; everywhere
// else the device is asked through expo-localization. lib/i18n.ts names
// deviceLocale.ts for Node's loader, so Metro is what answers with the
// web twin on web alone (metro.config.js) — without that answer the web
// first load ships expo-localization to be told what the page knows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const { resolver } = createRequire(import.meta.url)(path.join(root, "metro.config.js"));

test("Metro answers with the web device locale on web alone", () => {
  const at = (platform: string) =>
    resolver.resolveRequest(
      { resolveRequest: () => ({ type: "sourceFile", filePath: path.join(root, "lib", "device", "deviceLocale.ts") }) },
      "x",
      platform
    ).filePath;
  assert.equal(at("web"), path.join(root, "lib", "device", "deviceLocale.web.ts"));
  for (const platform of ["ios", "android"]) assert.equal(at(platform), path.join(root, "lib", "device", "deviceLocale.ts"));
});
