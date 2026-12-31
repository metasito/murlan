import { readFileSync } from "node:fs";
import path from "node:path";
import { BUNDLE_INPUTS } from "../../scripts/dev/distFresh.mjs";
import { matcher } from "../../tools/ci/codeowners.mjs";
import { moduleEdges } from "./moduleEdges.ts";
import { blankComments } from "./sourceScan.ts";
import { localPath } from "./specifiers.ts";
import { trackedFiles } from "./trackedFiles.ts";
import { loadWorkflow } from "./workflow.ts";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const CODE = /\.(m?[jt]sx?|cjs)$/;
const PLATFORM = ["", ".web", ".native", ".ios", ".android"];
const EXTENSION = ["", ".ts", ".tsx", ".mjs", ".js", ".cjs", ".json"];

/**
 * The tracked files each job of ci.yml reads, worked out from the workflow and the code rather than
 * from the table it judges. A static reading: it follows imports, `require`, jest mocks and paths written
 * as literals, and misses a path a file computes at run time.
 */
export function jobReads(root = repoRoot, tracked = trackedFiles(root)) {
  const has = new Set(tracked);
  const read = (file: string) => readFileSync(path.join(root, file), "utf8");
  const under = (dir: string) => tracked.filter((f) => f.startsWith(dir));
  const answers = (at: string) =>
    [at, at.replace(/\.(m?js|tsx?)$/, ""), `${at}/index`].flatMap((b) => PLATFORM.flatMap((p) => EXTENSION.map((e) => b + p + e))).filter((f) => has.has(f));

  /** Tracked files a string names: from the root, from the file's own folder, or as path.join's pieces. */
  const literals = (file: string): string[] => {
    const code = blankComments(read(file));
    const whole = [...code.matchAll(/(["'`])((?:(?!\1)[^\n])+)\1/g)].map((m) => m[2]!.replace(/\$\{[^}]*\}\/?/g, ""));
    const joined = [...code.matchAll(/(?:["'][\w.@()+-]+["']\s*,\s*)+["'][\w.@()+-]+["']/g)].map((m) => [...m[0].matchAll(/["']([^"']+)["']/g)].map((p) => p[1]).filter((p) => p !== "..").join("/"));
    return [...whole, ...joined].flatMap((s) => [path.posix.normalize(s).replace(/^(\.\.\/)+/, ""), path.posix.join(path.posix.dirname(file), s)]).flatMap(answers).filter((f) => f !== file);
  };

  /** `roots` and every module they load; a file `reads` accepts also gives up the paths it names. */
  const closure = (roots: string[], reads: (file: string) => boolean = () => false): Set<string> => {
    const seen = new Set<string>();
    const opened: string[] = [];
    const queue = [...roots];
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      if (seen.has(file)) continue;
      seen.add(file);
      if (!CODE.test(file)) continue;
      for (const edge of moduleEdges(file, read(file))) if (edge.local) queue.push(...answers(localPath(file, edge.spec)!));
      if (reads(file)) for (const named of literals(file)) (CODE.test(named) && !named.startsWith("tests/") ? queue : opened).push(named);
    }
    return new Set([...seen, ...opened]);
  };

  const scripts = JSON.parse(read("package.json")).scripts as Record<string, string>;
  /** The tracked files a shell text names, and every npm script it runs, as `package.json#name`. */
  const named = (text: string, ran = new Set<string>()): string[] => [
    ...[...text.matchAll(/[\w./@-]+\.\w+/g)].map((m) => m[0].replace(/^\.\//, "")).filter((f) => has.has(f)),
    ...[...text.matchAll(/npm (?:run )?([\w:-]+)/g)].flatMap(([, name]) => {
      if (ran.has(name!) || !(name! in scripts)) return [];
      ran.add(name!);
      return [`package.json#${name}`, ...[scripts[`pre${name}`] ?? "", scripts[name!]!].flatMap((s) => named(s, ran))];
    }),
  ];
  const jobs = loadWorkflow("ci.yml").jobs;
  /** What a job's own steps name: scripts it runs and the composite actions it uses. */
  const steps = (job: string): string[] =>
    (jobs[job]?.steps ?? []).flatMap((s) => [...named(s.run ?? ""), ...(/^\.\/(.+)/.exec(s.uses ?? "")?.slice(1).flatMap((dir) => under(`${dir}/`)) ?? [])]);

  const ignored = read(".dockerignore").split(/\r?\n/).filter((l) => l && !l.startsWith("#"));
  /** Docker's own reading, last line wins: `.dockerignore` lists all that `expo:web:build`, `server:build` and the assembly get in production. */
  const inImage = (file: string) =>
    ignored.reduce((kept, line) => {
      const [on, pattern] = line.startsWith("!") ? [true, line.slice(1)] : [false, line];
      const hit = pattern === "*" || (pattern.startsWith("**/") ? matcher(pattern.slice(3))(path.posix.basename(file)) : new RegExp(`^${pattern.replace(/[.+()]/g, "\\$&").replace(/\*/g, "[^/]*")}(/|$)`).test(file));
      return hit ? on : kept;
    }, true);

  const metroReads = ["entry.ts", ...under("app/"), "metro.config.js", "babel.config.js"];
  const web = [...closure(metroReads, (f) => f === "metro.config.js")].filter((f) => !/\.(native|ios|android)\.\w+$/.test(f));
  const bundled = tracked.filter((f) => BUNDLE_INPUTS.some((i) => f === i || f.startsWith(`${i}/`)) && !/^modules\/[^/]+\/(ios|android)\/|\.md$/.test(f));
  const server = [...closure(["server/index.ts"]), ...under("migrations/")];
  const e2e = tracked.filter((f) => /^tests\/e2e\/.*\.ts$/.test(f) && !/\.nightly\.spec\.ts$|webPerf\.spec\.ts$|\.(parity|perf)\.config\.ts$/.test(f));
  const inSuite = (dir: string) => (f: string) => f.startsWith(dir) || f === "jest.config.js" || f === "metro.config.js";
  return {
    native: closure([...steps("native"), "jest.config.js", "babel.config.js", "app.json", "tsconfig.json", ...under("tests/native/").filter((f) => CODE.test(f))], inSuite("tests/native/")),
    browser: new Set([...closure([...steps("browser"), "tests/e2e/playwright.config.ts", ...e2e], inSuite("tests/e2e/")), ...web, ...bundled, ...server]),
    build: new Set([...closure(steps("build")), ...web, ...bundled, ...server, ...tracked.filter(inImage)]),
    lint: new Set([
      ...steps("lint"),
      ...tracked.filter((f) => CODE.test(f) && !/^(docs\/research|\.claude)\//.test(f)),
      ...tracked.filter((f) => /^(tsconfig\.json|config\/.*\.json|\.squawk\.toml|migrations\/.*\.sql|deploy\/alerts.*\.yml)$/.test(f)),
    ]),
  };
}
