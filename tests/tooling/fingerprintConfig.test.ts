// The fingerprint is the runtime version installed builds take updates for (app.json).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createFingerprintAsync } from "@expo/fingerprint";

const root = path.resolve(import.meta.dirname, "..", "..");

test("editing a package.json script does not change the fingerprint", async () => {
  // One directory per package.json: the library `require`s it, so a rewrite would be read from cache.
  const made: string[] = [];
  const hash = async (start: string) => {
    const dir = mkdtempSync(path.join(tmpdir(), "fingerprint-"));
    made.push(dir);
    const real = JSON.stringify(path.join(root, "fingerprint.config.js"));
    writeFileSync(path.join(dir, "fingerprint.config.js"), `module.exports = require(${real});`);
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "x", scripts: { start } }));
    return (await createFingerprintAsync(dir, { silent: true })).hash;
  };
  try {
    assert.equal(await hash("expo start"), await hash("expo start --clear"));
  } finally {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  }
});
