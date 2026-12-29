// metro.config.js resolves zod's every-locale index to an empty module, which holds only while
// nothing the bundle ships reads `z.locales`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { encodeOfflineSave } from "../../lib/offlineSave.ts";
import { state } from "../support/game.ts";
import { scanSources, sourcesUnder } from "../helpers/sourceScan.ts";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const require = createRequire(import.meta.url);
const SHIPPED = ["app", "components", "context", "lib", "shared"];

const OTHER_BINDING =
  /import\s+(?!(?:type\s+)?\{ z \} from|\* as z from "zod\/mini"|en from "zod\/v4\/locales\/en\.cjs")[^;]*?from "zod[^"]*"/g;
const READS_LOCALES = /\bz\s*\.\s*(?:core\s*\.\s*)?locales\b/g;

test("the scans see what they are for", () => {
  const planted = (src: string, pattern: RegExp) => scanSources(pattern, [["x.ts", src]]).length;
  assert.equal(planted('import * as zod from "zod";', OTHER_BINDING), 1);
  assert.equal(planted('import { z as y } from "zod";', OTHER_BINDING), 1);
  assert.equal(planted('import { en } from "zod/locales";', OTHER_BINDING), 1);
  assert.equal(planted('import type { z } from "zod";\nimport { z } from "zod";', OTHER_BINDING), 0);
  assert.equal(planted("z.config(z.locales.de());", READS_LOCALES), 1);
});

test("every shipped zod import binds `z`, and none reads its locales", () => {
  const sources = sourcesUnder(repoRoot, SHIPPED);
  assert.ok(scanSources(/from "zod(?:\/mini)?"/g, sources).length >= 5, "the scan found no zod import at all");
  assert.deepEqual(scanSources(OTHER_BINDING, sources), []);
  assert.deepEqual(scanSources(READS_LOCALES, sources), []);
});

test("Metro resolves zod's locale index, and only it, to an empty module", () => {
  const { resolver } = require(path.join(repoRoot, "metro.config.js"));
  const zodRoot = path.dirname(require.resolve("zod/package.json"));
  const at = (filePath: string) =>
    resolver.resolveRequest({ resolveRequest: () => ({ type: "sourceFile", filePath }) }, "x", "web");
  for (const ext of ["js", "cjs"]) {
    assert.deepEqual(at(path.join(zodRoot, "v4", "locales", `index.${ext}`)), { type: "empty" });
  }
  const en = path.join(zodRoot, "v4", "locales", "en.js");
  assert.deepEqual(at(en), { type: "sourceFile", filePath: en });
});

test("the English locale comes from the copy of zod the schemas use, not a CommonJS one beside it", () => {
  const { resolver } = require(path.join(repoRoot, "metro.config.js"));
  const at = (filePath: string) =>
    resolver.resolveRequest({ resolveRequest: () => ({ type: "sourceFile", filePath }) }, "x", "web");
  const named = require.resolve("zod/v4/locales/en.cjs");
  const { filePath } = at(named);
  assert.equal(filePath, named.replace(/\.cjs$/, ".js"));
  assert.ok(existsSync(filePath), "zod ships no ES module twin of the file shared/zod.ts names");
  const elsewhere = require.resolve("typescript/package.json").replace("package.json", "x.cjs");
  assert.equal(at(elsewhere).filePath, elsewhere);
});

test("the client's schemas still run with every zod file Metro stubs out removed", async () => {
  const { resolver } = require(path.join(repoRoot, "metro.config.js"));
  const stubbed = (filePath: string) =>
    resolver.resolveRequest({ resolveRequest: () => ({ type: "sourceFile", filePath }) }, "x", "web").type === "empty";
  const zodRoot = path.dirname(require.resolve("zod/package.json"));
  const stubs: string[] = [];
  const result = await build({
    stdin: {
      resolveDir: repoRoot,
      loader: "ts",
      contents: `
        import { decodeOfflineSave } from "./lib/offlineSave.ts";
        import { gameStateSchema, roundOverSchema } from "./shared/protocol.ts";
        export const run = (raw, wire) => ({
          save: decodeOfflineSave(raw).kind,
          wire: gameStateSchema.safeParse(wire).success,
          refusal: roundOverSchema.safeParse({}).error.issues[0].message,
        });`,
    },
    bundle: true,
    write: false,
    platform: "neutral",
    format: "esm",
    logLevel: "silent",
    plugins: [
      {
        name: "metro-stubs",
        setup(b) {
          b.onLoad({ filter: /zod[\\/]v4[\\/].*\.js$/ }, async (args) => {
            if (!stubbed(args.path)) return undefined;
            stubs.push(path.relative(zodRoot, args.path).split(path.sep).join("/"));
            // Metro's empty module has no names and reads of one give undefined; esbuild insists on the name.
            const names = Object.keys(await import(pathToFileURL(args.path).href));
            return { contents: names.map((n) => `export const ${n} = undefined;`).join("\n"), loader: "js" };
          });
        },
      },
    ],
  });
  assert.ok(stubs.includes("v4/core/compile.js") && stubs.includes("v4/core/to-json-schema.js"), `stubbed ${stubs}`);
  const text = result.outputFiles[0].text;
  const { run } = await import(`data:text/javascript;base64,${Buffer.from(text).toString("base64")}`);
  const raw = encodeOfflineSave({ gameState: state(), match: { length: "short", target: 5, over: false, winners: [], isDraw: false, scores: {}, rounds: [] }, dealFirstSeat: 0 });
  const wire = { players: [{ id: "p", name: "n", hand: ["3_spades"], handCount: 1 }], currentTurnIndex: 0, roundOver: false, finishingOrder: [], playedRanks: [], openingCard: null, lastPlayedCombination: null, turn: "t", turnRemainingMs: 1 };
  assert.deepEqual(run(raw, wire), { save: "ok", wire: true, refusal: "Invalid input: expected array, received undefined" });
});

test("what the client reaches of the schemas carries no classic zod", async () => {
  const { metafile } = await build({
    entryPoints: ["lib/offlineSave.ts", "shared/protocol.ts", "shared/playerReport.ts"].map((f) => path.join(repoRoot, f)),
    bundle: true,
    write: false,
    metafile: true,
    platform: "neutral",
    format: "esm",
    outdir: "out",
    logLevel: "silent",
  });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.some((f) => f.includes("zod/v4/mini")), "the bundle holds no zod/mini: the scan looked at nothing");
  assert.deepEqual(inputs.filter((f) => f.includes("zod/v4/classic") || f.endsWith("shared/httpSchemas.ts")), []);
});
