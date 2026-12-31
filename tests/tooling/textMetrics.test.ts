// tests/tooling/textMetrics.test.ts — components/table/textMetrics.generated.ts still holds the
// width every table notice string shapes to, in every locale. That its spec is what the notices
// draw is tests/native/noticeText.test.tsx's.
//
// The table's layout sizes a notice from that file before the notice renders, so a string edited
// without regenerating it lays out at its old width.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OUT, TABLE_TEXT, renderTextMetrics, textMetrics } from "../../scripts/fonts/build-text-metrics.mjs";
import { TEXT_METRICS } from "../../components/table/textMetrics.generated.ts";
import { RECONNECT_CODES } from "../../components/table/connectionNote.ts";
import { clothFit, clothWidth } from "../../components/table/clothFit.ts";
import { tableFontSize } from "../../components/cardFaceModel.ts";
import { tableLayout } from "../../components/tableLayout.ts";
import { USERNAME_MAX } from "../../shared/username.ts";
import { PHONES } from "../e2e/helpers/phones.ts";
import { TABLETS } from "../e2e/helpers/tableScenes.ts";
import { SUPPORTED_LOCALES, catalogs } from "../../shared/i18n.ts";
import { urgentThresholdSeconds } from "../../components/turnTimerUi.ts";
import { CLOCK_CEILING_MS } from "../../shared/clock.ts";
import { TURN_TIMEOUT_MS } from "../../lib/game/gameEngine.ts";
import { afkTimeoutMs, voteDeadlineMs } from "../../server/game/gameTimers.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (file: string) => readFileSync(path.join(repoRoot, file), "utf8");
const generated = textMetrics().catch((error: unknown) => error);
async function fresh() {
  const metrics = await generated;
  assert.ok(!(metrics instanceof Error), `the generator failed: ${String(metrics)}`);
  return metrics as Awaited<ReturnType<typeof textMetrics>>;
}
const specKeys = Object.values(TABLE_TEXT).flatMap((roles) => Object.values(roles).flat());
const spec = new Set(specKeys);

type Run = { units: number; fallback: readonly string[] };
const runsOf = (metrics: { runs: unknown }, locale: string) => {
  const byKind = (metrics.runs as Record<string, Record<string, Record<string, Run>> | undefined>)[locale];
  assert.ok(byKind, `no runs for ${locale}`);
  return Object.entries(byKind).flatMap(([kind, byKey]) => Object.entries(byKey).map(([key, run]) => [`${kind}/${key}`, run] as const));
};

/** Every path at which `a` and `b` differ, a key one side lacks included. */
function drift(a: unknown, b: unknown, at = ""): string[] {
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return Object.is(a, b) ? [] : [at];
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].flatMap((k) =>
    k in left && k in right ? drift(left[k], right[k], `${at}/${k}`) : [`${at}/${k}`]
  );
}

test("the committed metrics are what the served fonts and locales shape to now", async () => {
  const metrics = await fresh();
  assert.deepEqual(drift(metrics, TEXT_METRICS), [], "run `node scripts/fonts/build-text-metrics.mjs`");
  assert.equal(readFileSync(OUT, "utf8"), renderTextMetrics(metrics), "run `node scripts/fonts/build-text-metrics.mjs`");
});

test("every locale is measured for every key the spec names, and the spec is not empty", () => {
  assert.deepEqual(Object.keys(TEXT_METRICS.runs).sort(), [...SUPPORTED_LOCALES].sort());
  for (const [kind, roles] of Object.entries(TABLE_TEXT)) assert.ok(Object.values(roles).flat().length > 0, `${kind} names no key`);
  for (const code of RECONNECT_CODES) assert.ok(spec.has(`server.${code}`), `the spec lost ${code}`);
  for (const locale of SUPPORTED_LOCALES) {
    const runs = runsOf(TEXT_METRICS, locale);
    assert.equal(runs.length, specKeys.length, `${locale} measures ${runs.length} of ${specKeys.length} runs`);
    for (const [key, run] of runs) {
      const words = (catalogs[locale] as Record<string, string>)[key.slice(key.indexOf(":") + 1)]!.replace(/\{\{\w+\}\}/g, "").trim();
      assert.equal(run.units > 0, words !== "", `${locale} ${key} shaped to ${run.units}`);
    }
  }
  for (const [name, face] of Object.entries(TEXT_METRICS.faces)) assert.ok(face.widestGlyph > 0, `${name} has no glyph`);
});

test("every code a reconnected note translates is what the server emits, and is measured", () => {
  const server = readdirSync(path.join(repoRoot, "server"), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts") && !f.includes("test"))
    .map((f) => read(`server/${f}`))
    .join("\n");
  const emits = [...server.matchAll(/emit\("game:player_reconnected",[\s\S]*?\n\s*\}\);/g)].map((m) => m[0]);
  assert.equal(emits.length, 1, `the server emits game:player_reconnected from ${emits.length} places`);
  const emitted = [...emits[0]!.matchAll(/payload\("(\w+)"/g)].map((m) => m[1]);
  assert.ok(emitted.length >= 1, "the game:player_reconnected emit carries no payload code: the scan has stopped seeing it");
  assert.deepEqual([...new Set(emitted)].sort(), [...RECONNECT_CODES].sort());
  for (const code of RECONNECT_CODES) {
    assert.ok(`server.${code}` in catalogs.en, `locales/en.ts has no server.${code}`);
    assert.ok(spec.has(`server.${code}`), `server.${code} is not measured`);
  }
});

test("a glyph the served font lacks is listed by codepoint, not measured as nothing", () => {
  for (const locale of SUPPORTED_LOCALES) {
    for (const [key, run] of runsOf(TEXT_METRICS, locale)) {
      for (const cp of run.fallback) assert.match(cp, /^U\+[0-9A-F]{4,6}$/, `${locale} ${key} lists ${cp}`);
    }
  }
});

test("a suit a notice starts writing, which the served font lacks, is listed and given a width", async () => {
  const key = specKeys[0]!;
  const en = { ...catalogs.en, [key]: "3♠" } as Record<string, string>;
  const planted = await textMetrics({ root: repoRoot, locales: { ...catalogs, en } });
  assert.deepEqual([...new Set(runsOf(planted, "en").flatMap(([, run]) => run.fallback))], ["U+2660"]);
  assert.ok((planted.fallbackEm as Record<string, number>)["U+2660"]! > 0);
});

test("every fallback glyph a run lists has an assumed width, and no other does", () => {
  const listed = new Set(SUPPORTED_LOCALES.flatMap((l) => runsOf(TEXT_METRICS, l).flatMap(([, run]) => run.fallback)));
  assert.deepEqual(Object.keys(TEXT_METRICS.fallbackEm).sort(), [...listed].sort());
});

test("a letter the served font lacks stops the generator rather than being given a width", async () => {
  const key = specKeys[0]!;
  const en = { ...catalogs.en, [key]: "Ж" } as Record<string, string>;
  await assert.rejects(() => textMetrics({ root: repoRoot, locales: { ...catalogs, en } }), /U\+0416 \(Ж\).*no width to assume for a letter/);
});

test("the served subsets shape like the full fonts wherever they have the glyph", async () => {
  const full = await textMetrics({ fontFile: (family) => path.join(repoRoot, "assets", "fonts", `${family}.ttf`) });
  const metrics = await fresh();
  let compared = 0;
  for (const locale of SUPPORTED_LOCALES) {
    const served = new Map(runsOf(metrics, locale));
    for (const [key, run] of runsOf(full, locale)) {
      const subset = served.get(key)!;
      if (subset.fallback.join() !== run.fallback.join()) continue;
      compared++;
      assert.equal(subset.units, run.units, `${locale} ${key}: the served subset shapes to ${subset.units}, the full font to ${run.units}`);
    }
  }
  assert.ok(compared >= specKeys.length * SUPPORTED_LOCALES.length - 10, `only ${compared} runs compared`);
});

test("a locale missing a key the table draws stops the generator rather than falling back", async () => {
  const [key] = specKeys;
  const { [key!]: _dropped, ...sq } = catalogs.sq as Record<string, string>;
  await assert.rejects(
    () => textMetrics({ root: repoRoot, locales: { ...catalogs, sq } }),
    new RegExp(`locales/sq\\.ts has no "${key!.replace(/\./g, "\\.")}"`)
  );
});

test("what an exchange says is never cut, with names as long as they may be, in every language and on every table", () => {
  const said = ["chipOneWayYou", "chipOneWay", "chipGive", "pillNothing", "pileYouGive", "pileGivesYou", "pileGives", "waitingForYou", "watching"].map((k) => `exchange.${k}`).concat("exchangeAnnouncement.noExchangeText");
  // Thirty capitals as wide as a W are left to end in dots: one such name is a line by itself.
  const names = ["Ana", "Konstantinos_Maximilianus_1998", "W".repeat(12), "abcdefghijklmnopqrstuvwxyz".repeat(2).slice(0, USERNAME_MAX)];
  for (const { width, height } of [...PHONES, ...TABLETS]) {
    const l = tableLayout({ width, height, insets: { top: 0, bottom: 0, left: 0, right: 0 } });
    const { pass, ask } = l.exchangeWords;
    const room = Math.min(pass.w, ask.w);
    const lineH = Math.min(pass.h, ask.h / 2);
    for (const locale of SUPPORTED_LOCALES)
      for (const key of said)
        for (const name of names) {
          const words = catalogs[locale] as Record<string, string>;
          for (const card of ["2♥", words["cardView.jokerColored"]!, words["cardView.jokerBlack"]!]) {
            const text = words[key]!.replace("{{card}}", card).replace(/\{\{\w+\}\}/g, name);
            const { size, lines } = clothFit(text, room / l.furniture);
            const drawn = (part: string) => clothWidth(part) * tableFontSize(size, l.furniture);
            const set = lines === 1 ? [text] : text.split(" ").reduce<string[]>((rows, word) => (rows.length > 0 && drawn(`${rows.at(-1)} ${word}`) <= room ? [...rows.slice(0, -1), `${rows.at(-1)} ${word}`] : [...rows, word]), []);
            assert.ok(set.length <= lines && set.every((row) => drawn(row) <= room + 0.01), `${width}x${height} ${locale}: "${text}" in ${lines} of ${room}`);
            assert.ok(lineH / lines >= tableFontSize(size, l.furniture), `${width}x${height}: ${lines} lines in ${lineH}`);
          }
        }
  }
});

test("no clock a seat is given runs past its ceiling, nor counts out more digits than its bead holds", () => {
  assert.ok(String(Math.ceil(urgentThresholdSeconds(CLOCK_CEILING_MS / 1000))).length <= 2);
  for (const [name, ms] of [["an offline turn", TURN_TIMEOUT_MS]] as const)
    assert.ok(ms <= CLOCK_CEILING_MS, `${name} counts from ${ms} ms, over the clock's ${CLOCK_CEILING_MS} ms ceiling`);
  const knobs = [["MURLAN_AFK_TIMEOUT_MS", afkTimeoutMs], ["MURLAN_VOTE_DEADLINE_MS", voteDeadlineMs]] as const;
  const saved = knobs.map(([env]) => [env, process.env[env]] as const);
  try {
    for (const [env, read] of knobs) {
      delete process.env[env];
      assert.ok(read() <= CLOCK_CEILING_MS, `${env} unset gives ${read()} ms, over the ${CLOCK_CEILING_MS} ms ceiling`);
      process.env[env] = String(CLOCK_CEILING_MS);
      assert.equal(read(), CLOCK_CEILING_MS);
      process.env[env] = String(CLOCK_CEILING_MS + 1);
      assert.throws(read, new RegExp(`${env}=${CLOCK_CEILING_MS + 1} is over its ${CLOCK_CEILING_MS} ms ceiling`));
    }
  } finally {
    for (const [env, value] of saved) {
      if (value === undefined) delete process.env[env];
      else process.env[env] = value;
    }
  }
});
