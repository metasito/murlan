// A web page has English and downloads another language when it is chosen; everywhere else all three are there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import * as everywhere from "../../shared/catalogs.ts";
import * as web from "../../shared/catalogs.web.ts";
import { SUPPORTED_LOCALES } from "../../shared/i18n.ts";

const root = path.resolve(import.meta.dirname, "..", "..");
const { resolver } = createRequire(import.meta.url)(path.join(root, "metro.config.js"));

test("Metro answers with the web catalogues on web alone", () => {
  const at = (platform: string) =>
    resolver.resolveRequest({ resolveRequest: () => ({ type: "sourceFile", filePath: path.join(root, "shared", "catalogs.ts") }) }, "x", platform).filePath;
  assert.equal(at("web"), path.join(root, "shared", "catalogs.web.ts"));
  for (const platform of ["ios", "android"]) assert.equal(at(platform), path.join(root, "shared", "catalogs.ts"));
});

test("on web a language is absent until it is asked for, asked for once, and then the one the server has", async () => {
  assert.deepEqual(Object.keys(web.catalogs), ["en"]);
  assert.equal(web.loadCatalog("en"), null);
  const first = web.loadCatalog("it");
  assert.ok(first);
  assert.equal(web.loadCatalog("it"), first, "a second asker starts a second download");
  await first;
  assert.deepEqual(Object.keys(web.catalogs).sort(), ["en", "it"], "Albanian came with Italian");
  await web.loadCatalog("sq");
  assert.deepEqual(web.catalogs, everywhere.catalogs);
  for (const locale of SUPPORTED_LOCALES) {
    assert.equal(web.loadCatalog(locale), null);
    assert.equal(everywhere.loadCatalog(locale), null);
  }
});
