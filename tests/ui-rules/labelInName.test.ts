// tests/ui-rules/labelInName.test.ts — what a form field shows is what it is called (WCAG 2.5.3).
//
// A voice-control user says the words on screen. A `<FormField label>` whose
// input is spoken as something else must carry the visible words inside the
// spoken name, in every locale, or "tap Username" finds nothing named "Nome utente".
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { sourcesUnder } from "../helpers/sourceScan.ts";
import { en } from "../../locales/en.ts";
import { it } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";

type Key = keyof typeof en;
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIELD = /<FormField\s+label=\{t\("([^"]+)"\)\}[\s\S]*?<\/FormField>/g;
const SPOKEN = /accessibilityLabel=\{t\("([^"]+)"\)\}/;

const PAIRS: [Key, Key][] = sourcesUnder(repoRoot, ["app", "components/screens"], /\.tsx$/).flatMap(([, source]) =>
  [...source.matchAll(FIELD)].flatMap((m) => {
    const spoken = SPOKEN.exec(m[0]);
    return spoken ? [[m[1] as Key, spoken[1] as Key] as [Key, Key]] : [];
  })
);

test("every account form's fields are found", () => {
  assert.ok(PAIRS.length >= 7, `only ${PAIRS.length} form fields found`);
});

for (const [name, locale] of Object.entries({ en, it, sq })) {
  test(`${name}: every form field's spoken name contains its visible label`, () => {
    const broken = PAIRS.filter(([shown, spoken]) => !locale[spoken].toLowerCase().includes(locale[shown].toLowerCase())).map(
      ([shown, spoken]) => `${shown} "${locale[shown]}" is not in ${spoken} "${locale[spoken]}"`
    );
    assert.deepEqual(broken, []);
  });
}
