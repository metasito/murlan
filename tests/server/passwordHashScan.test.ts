// The source scan beside passwordHash.test.ts's behaviour tests, apart so the mutation run keeps those.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { sourcesUnder } from "../helpers/sourceScan.ts";

const REPO = path.resolve(import.meta.dirname, "..", "..");

test("server/http/passwordHash.ts is the only file that hashes a password", () => {
  const sources = sourcesUnder(REPO, ["server", "scripts"], /\.(ts|mjs|js)$/);
  const hashes = sources.filter(([, text]) => /["']bcrypt(js)?["']|\b(argon2|scrypt|pbkdf2)(Sync)?\b/.test(text)).map(([file]) => file);
  assert.ok(sources.some(([file]) => file === "scripts/reset-password.mjs"), "the scan never read the reset script");
  assert.deepEqual(hashes, ["server/http/passwordHash.ts"]);
});
