// tests/ui-rules/relativeTime.test.ts — "how long ago" sits mid-sentence on most screens
// ("Last seen · just now"), so the catalogue stores it lowercase and the one caller that
// opens a line with it capitalises there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { relativeTime, relativeTimeLine } from "../../lib/relativeTime.ts";
import { catalogs, SUPPORTED_LOCALES, translate } from "../../shared/i18n.ts";

for (const locale of SUPPORTED_LOCALES) {
  test(`${locale}: the relative-time words start lowercase, and open a line capitalised`, () => {
    const words = Object.entries(catalogs[locale]).filter(([key]) => key.startsWith("friends.time"));
    assert.ok(words.length >= 7, `${locale}: expected the friends.time* keys, got ${words.length}`);
    for (const [key, value] of words) assert.ok(!/^\p{Lu}/u.test(value), `${locale} ${key}: "${value}"`);

    const t = ((key: string, params?: Record<string, string | number>) => translate(locale, key as never, params)) as never;
    const tn = ((base: string, count: number) => translate(locale, `${base}_${count === 1 ? "one" : "other"}` as never, { count })) as never;
    const now = new Date().toISOString();
    assert.match(relativeTime(now, t, tn), /^\p{Ll}/u);
    assert.match(relativeTimeLine(now, t, tn), /^\p{Lu}/u);
    assert.match(relativeTimeLine(null, t, tn), /^\p{Lu}/u);
  });
}
