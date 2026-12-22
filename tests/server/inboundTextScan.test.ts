// The source scan beside schemaRefusal.test.ts's behaviour tests, apart so the mutation run keeps those.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("every inbound string is `text()`, except the crash report whose NULs telemetryText strips", () => {
  for (const [file, exempt, floor] of [
    ["httpSchemas.ts", /export const ClientErrorSchema = [\s\S]*?\n\}\);/, 15],
    ["socketSchemas.ts", undefined, 2],
  ] as const) {
    const source = readFileSync(new URL(`../../shared/${file}`, import.meta.url), "utf8");
    if (exempt) assert.match(source, exempt, `${file}: the exempt schema moved`);
    const scanned = exempt ? source.replace(exempt, "") : source;
    assert.ok((scanned.match(/\btext\(\)/g) ?? []).length >= floor, `${file}: too few text() fields — the scan is reading the wrong thing`);
    assert.doesNotMatch(scanned, /\.string\(/, `${file}: a bare string schema lets a NUL reach Postgres`);
  }
});
