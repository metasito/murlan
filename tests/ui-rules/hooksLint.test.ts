// The react-hooks rules stay on: no config block switches an adopted one off for a directory, and no
// comment in the client's source switches any of them off for a site (ADR-0005).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ESLint } from "eslint";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { ADOPTED } from "../helpers/adoptedHookRules.ts";
import { directives, syntaxErrors, type Directive } from "../helpers/hookSuppression.ts";
import { cacheFor } from "../helpers/cacheDir.ts";
import { trackedFiles } from "../helpers/trackedFiles.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);

/** The one rule left off, and the only files it may be off for. */
const OFF_FOR_TESTS = "react-hooks/globals";
const OFF_ONLY_FOR = [
  "tests/native/gameSettingsSheetRows.test.tsx",
  "tests/native/settingsOverlay.test.tsx",
];
const ALWAYS_ON = ADOPTED.filter((rule) => rule !== OFF_FOR_TESTS);

type Block = { files?: string[]; rules?: Record<string, unknown> };

function blocksTurningOff(rule: string): Block[] {
  // `defineConfig` flattens as it returns, so what is required here is what runs.
  const config = require("../../eslint.config.js") as Block[];
  return config.filter((block) => {
    const level = block.rules?.[rule];
    return level === "off" || level === 0;
  });
}

const SOURCE_DIRS = ["app", "components", "context", "lib"];

const sourceFiles = (dir: string): string[] => trackedFiles(ROOT, dir).filter((f) => /\.tsx?$/.test(f));

const FAULT = {
  inline: "inline rule config, which sets a level rather than asking for an exemption",
  all: "names no rule, so it disables all of them",
  rule: "switches a react-hooks rule off, which is eslint.config.js's call",
};

/** Why each comment in `source` switches a react-hooks rule off, with the line it sits on. */
function suppressionFaults(source: string, file = "scan.tsx"): { line: number; why: string }[] {
  return directives(source, file).flatMap(({ line, keyword, rules }) => {
    const why = faultOf(keyword, rules);
    return why ? [{ line, why }] : [];
  });
}

function faultOf(keyword: Directive["keyword"], rules: string[]): string | null {
  const ours = rules.some((rule) => rule.startsWith("react-hooks/"));
  if (keyword === "eslint") return ours ? FAULT.inline : null;
  if (rules.length === 0) return FAULT.all;
  return ours ? FAULT.rule : null;
}

describe("the react-hooks 7 rules #891 adopted stay adopted", () => {
  for (const rule of ALWAYS_ON) {
    test(`${rule} is off nowhere — the exemptions are per-site instead`, () => {
      assert.deepEqual(
        blocksTurningOff(rule).map((block) => block.files),
        [],
        "a whole directory exempted again; #891 read 21 sites one at a time for this reason"
      );
    });
  }

  test(`${OFF_FOR_TESTS} is off for the files on OFF_ONLY_FOR and nothing else`, () => {
    const off = blocksTurningOff(OFF_FOR_TESTS);
    // A block with no `files` applies to every file, which the `?? []` below
    // would read as none — the one shape that turns the rule off repo-wide and
    // still matches an empty list.
    assert.deepEqual(
      off.filter((block) => !block.files),
      [],
      "a block naming no files turns this rule off everywhere"
    );
    assert.deepEqual(
      off.flatMap((block) => block.files ?? []),
      OFF_ONLY_FOR,
      "a Probe whose sibling consumer is the subject is the only thing this exemption is for"
    );
  });

  test(`every file ${OFF_FOR_TESTS} is off for still needs it`, { timeout: 240_000 }, async () => {
    // The list above is a claim about what the rule would say; this asks it.
    // The scan comes from the list too, so an exemption added anywhere is
    // asked about. ESLint reads an empty path list as the whole repository,
    // which is why the empty case is caught here rather than there.
    if (OFF_ONLY_FOR.length === 0) return;
    const lint = new ESLint({
      overrideConfig: { rules: { [OFF_FOR_TESTS]: "error" } },
      ruleFilter: ({ ruleId }) => ruleId === OFF_FOR_TESTS,
      // A location of its own, keyed by cacheFor: ESLint's key leaves out `ruleFilter`, and trusts a
      // plugin's meta version, which react-hooks 7.1.1 leaves at 7.0.0.
      cache: true,
      cacheStrategy: "content",
      cacheLocation: `${cacheFor("murlan-hooks-globals", [fileURLToPath(import.meta.url)])}/`,
    });
    const scanned = [...new Set(OFF_ONLY_FOR.map((file) => path.dirname(file)))];
    const reporting = (await lint.lintFiles(scanned))
      .filter((r) => r.messages.some((m) => m.ruleId === OFF_FOR_TESTS))
      .map((r) => path.relative(ROOT, r.filePath).replaceAll(path.sep, "/"))
      .sort();
    assert.deepEqual(reporting, [...OFF_ONLY_FOR].sort());
  });
});

describe("no source file switches a react-hooks rule off", () => {
  const files = SOURCE_DIRS.flatMap(sourceFiles);

  test("the directories it scans are the ones the rule covers", () => {
    // A scan that misses a directory passes by construction, so the list comes
    // from the config block that enables the rule rather than from this file.
    const config = require("../../eslint.config.js") as Block[];
    const covered = config
      .filter((block) => block.rules?.["react-hooks/set-state-in-effect"] === "error")
      .flatMap((block) => block.files ?? [])
      .map((glob) => glob.split("/")[0]);
    assert.deepEqual(SOURCE_DIRS, covered);
    for (const dir of SOURCE_DIRS) assert.ok(sourceFiles(dir).length > 0, `${dir} is empty`);
  });

  // Each row is a form ESLint honours, or prose that only reads like one.
  const FORMS: [string, string | null, string?][] = [
    ["/* eslint-disable */", FAULT.all],
    ["/* eslint-disable */ // see docs/agents/RULES.md", FAULT.all],
    ['/* eslint react-hooks/refs: "off" */', FAULT.inline],
    ['/* eslint\n   react-hooks/globals: "off" */', FAULT.inline],
    ["/* eslint-disable\n   react-hooks/refs */", FAULT.rule],
    ["// eslint-disable-line react-hooks/exhaustive-deps", FAULT.rule],
    ["// eslint-disable-next-line react-hooks/refs -- the reason, stated", FAULT.rule],
    ["// eslint-disable-next-line react-hooks/refs, and never do this", FAULT.rule],
    // A backtick in a regex literal is not a template opener, which only a parse can tell.
    ["const q = /[`]/;\n// eslint-disable-next-line react-hooks/refs\nconst n = `y`;", FAULT.rule],
    ["const s = `a${/* eslint-disable react-hooks/refs */ 1}b`;", FAULT.rule],
    // A type assertion in a .ts file, an unclosed JSX tag in a .tsx one.
    ["const a = <string>foo;\n// eslint-disable-next-line react-hooks/refs\n", FAULT.rule, "lib/x.ts"],
    ["// eslint-disable-next-line no-console", null],
    ["// a bare `eslint-disable-next-line` reopens the class", null],
    ['const s = "/* eslint-disable */";', null],
    ["const s = `/* eslint-disable */`;", null],
  ];

  test("each form that would reopen the class is a fault, and prose is not", () => {
    for (const [source, why, file] of FORMS)
      assert.deepEqual(suppressionFaults(source, file).map((fault) => fault.why), why ? [why] : [], source);
    assert.equal(suppressionFaults("const a = 1;\n\n/* eslint-disable */")[0]?.line, 3);
  });

  test("every file the scan reads parses, so none of them reads as having no comments", () => {
    // A file with an unclosed JSX tag has no comments after it, and no complaint about it.
    const unparsed = files.flatMap((file) => {
      const errors = syntaxErrors(readFileSync(path.join(ROOT, file), "utf8"), file);
      return errors.length ? [`${file} — ${errors.length} syntax errors`] : [];
    });
    assert.deepEqual(
      unparsed,
      [],
      "the scan reads a file it cannot parse as a file with no comments in it"
    );
  });

  test("a file that does not parse is reported as one, rather than as clean", () => {
    const broken = "const x = <string>y;\n// eslint-disable-next-line react-hooks/refs\n";
    assert.ok(syntaxErrors(broken, "components/X.tsx").length > 0);
    assert.deepEqual(syntaxErrors(broken, "lib/x.ts"), []);
  });

  test("no react-hooks rule is switched off in the source", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(path.join(ROOT, file), "utf8");
      for (const fault of suppressionFaults(source, file)) {
        offenders.push(`${file}:${fault.line} — ${fault.why}`);
      }
    }
    assert.deepEqual(
      offenders,
      [],
      "which react-hooks rule is on is eslint.config.js's to say, so the code is rewritten rather than the rule silenced"
    );
  });
});
