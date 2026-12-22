import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cacheName } from "../../scripts/dockerEngine.mjs";
import { blankComments } from "../helpers/sourceScan.ts";
import { trackedFiles } from "../helpers/trackedFiles.ts";
import { workflowFiles, loadWorkflow, type Workflow } from "../helpers/workflow.ts";
import { outputFromManifest } from "../helpers/workflowOutput.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (file: string) => readFileSync(path.join(repoRoot, file), "utf8");
function scannedFiles(): string[] {
  const keep: Record<string, RegExp> = { ".github": /\.(ya?ml|sh|mjs|js|ts)$/, scripts: /\.(mjs|sh|ts)$/, tools: /\.(mjs|sh|ts)$/ };
  return Object.entries(keep).flatMap(([dir, ext]) =>
    trackedFiles(repoRoot, dir).filter((f) => ext.test(f) && !f.split("/").includes("tests"))
  );
}

const NAMED = /^[a-z][\w.-]*(?:\/[\w.-]+)*(?::[\w][\w.-]*)?(?:@sha256:[0-9a-f]+)?$/;
const DOCKER_WORD = /\bdocker\s+/g;
export const UNREAD = "<a docker run, create or pull whose image the scan cannot read>";
const DOCKER_CALL = /(?:\bdocker\s*\(\s*|["'`]docker["'`]\s*,\s*)/g;
const MESSAGE = /\bnew\s+\w*Error\s*\(|\bconsole\.\w+\s*\(/g;
const GLOBAL_VALUE_FLAGS = new Set(["-c", "--config", "--context", "-H", "--host", "-l", "--log-level", "--tlscacert", "--tlscert", "--tlskey"]);
const STRING = String.raw`"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|` + "`(?:[^`\\\\]|\\\\.)*`";
const ARRAY_ELEMENT = new RegExp(String.raw`\s*(${STRING}|[^,\]]+?)\s*([,\]])`, "y");
const YAML_IMAGE =
  /^\s*(?:-\s+)?(?:(?:image|container|[A-Z_]*_IMAGE):\s*["']?|uses:\s*["']?docker:\/\/)(\$\{\{.*?\}\}|[^\s"'#]+)/;
const IMAGE_VARIABLE = /^\s*([A-Z_]*_IMAGE):\s*["']?([^\s"'#]*)/gm;

// Flags that take a value are listed, not the valueless ones: an unlisted flag then names the wrong image and reds.
const RUN_VALUE_FLAGS = new Set([
  ..."acehlmpuvw".split("").map((letter) => `-${letter}`),
  ...[
    "add-host", "annotation", "attach", "blkio-weight", "blkio-weight-device", "cap-add", "cap-drop",
    "cgroup-parent", "cgroupns", "cidfile", "cpu-period", "cpu-quota", "cpu-rt-period", "cpu-rt-runtime",
    "cpu-shares", "cpus", "cpuset-cpus", "cpuset-mems", "detach-keys", "device", "device-cgroup-rule",
    "device-read-bps", "device-read-iops", "device-write-bps", "device-write-iops", "dns", "dns-option",
    "dns-search", "domainname", "entrypoint", "env", "env-file", "expose", "gpus", "group-add", "health-cmd",
    "health-interval", "health-retries", "health-start-interval", "health-start-period", "health-timeout",
    "hostname", "ip", "ip6", "ipc", "isolation", "kernel-memory", "label", "label-file", "link",
    "link-local-ip", "log-driver", "log-opt", "mac-address", "memory", "memory-reservation", "memory-swap",
    "memory-swappiness", "mount", "name", "network", "network-alias", "oom-score-adj", "pid", "pids-limit",
    "platform", "publish", "pull", "restart", "runtime", "security-opt", "shm-size", "stop-signal",
    "stop-timeout", "storage-opt", "sysctl", "tmpfs", "ulimit", "user", "userns", "uts", "volume",
    "volume-driver", "volumes-from", "workdir",
  ].map((name) => `--${name}`),
]);
const VALUE_FLAGS = new Map([
  ["run", RUN_VALUE_FLAGS],
  ["create", RUN_VALUE_FLAGS],
  ["pull", new Set(["--platform"])],
]);

const withoutHashComments = (source: string) => source.replace(/^\s*#.*$/gm, "");

function takesValue(values: Set<string>, flag: string): boolean {
  if (flag.startsWith("--")) return !flag.includes("=") && values.has(flag);
  const letters = flag.slice(1);
  const first = [...letters].findIndex((letter) => values.has(`-${letter}`));
  return first === letters.length - 1;
}

type Arg = { text: string; read: boolean };

function dockerImage(args: Arg[]): string | undefined {
  let at = 0;
  while (args[at]?.read && args[at].text.startsWith("-")) at += takesValue(GLOBAL_VALUE_FLAGS, args[at].text) ? 2 : 1;
  if (args[at]?.read && ["container", "image"].includes(args[at].text)) at++;
  if (args[at] && !args[at].read) return UNREAD;
  const [command, ...rest] = args.slice(at).map((arg) => arg.text);
  const values = VALUE_FLAGS.get(command);
  if (!values) return undefined;
  for (let i = 0; i < rest.length; i++) {
    if (!rest[i].startsWith("-")) return rest[i];
    if (takesValue(values, rest[i])) i++;
  }
  return UNREAD;
}

function enclosingQuote(line: string, end: number): string | undefined {
  let quote: string | undefined;
  for (let i = 0; i < end; i++) {
    if (quote && line[i] === "\\") i++;
    else if (line[i] === quote) quote = undefined;
    else if (!quote && /["'`]/.test(line[i])) quote = line[i];
  }
  return quote;
}

function shellWords(line: string, from: number): string[] {
  const enclosing = enclosingQuote(line, from);
  const words: string[] = [];
  let word = "";
  let quote: string | undefined;
  for (let i = from; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = undefined;
      else word += c;
    } else if (c === enclosing || /[;&|]/.test(c)) break;
    else if (/["'`]/.test(c)) quote = c;
    else if (c === "\\") word += line[++i] ?? "";
    else if (/\s/.test(c)) {
      if (word) words.push(word);
      word = "";
    } else word += c;
  }
  if (word) words.push(word);
  return words.map((w) => w.replace(/[,)]+$/, ""));
}

function declared(code: string, name: string): Arg[] | undefined {
  const at = new RegExp(String.raw`\b(?:const|let|var)\s+${name}\s*=\s*`).exec(code);
  const write = new RegExp(
    String.raw`(?<![\w.$])${name}\s*(?:(?:\[[^\]]*\]\s*)?(?:[-+*/%&|^]|\?\?|&&|\|\|)?=(?![=>])|\.\s*(?:push|unshift|splice|fill|copyWithin|reverse|sort)\s*\()`,
    "g",
  );
  if (!at || [...code.matchAll(write)].length > 1) return undefined;
  const from = at.index + at[0].length;
  if (code[from] === "[") return arrayElements(code, from + 1);
  // The real cacheName, run on the ref read here: what it returns is checked like any other ref.
  const cached = /cacheName\(\s*(\w+)\s*\)/y;
  cached.lastIndex = from;
  const of = cached.exec(code)?.[1];
  if (of) {
    const ref = declared(code, of);
    if (ref?.length !== 1 || !ref[0]!.read) return undefined;
    try {
      return [{ text: cacheName(ref[0]!.text), read: true }];
    } catch {
      return undefined;
    }
  }
  const literal = new RegExp(STRING, "y");
  literal.lastIndex = from;
  const value = literal.exec(code)?.[0];
  return value ? [{ text: value.slice(1, -1), read: true }] : undefined;
}

function arrayElements(code: string, from: number): Arg[] {
  const raw: string[] = [];
  ARRAY_ELEMENT.lastIndex = from;
  for (let m = ARRAY_ELEMENT.exec(code); m; m = m[2] === "]" ? null : ARRAY_ELEMENT.exec(code)) raw.push(m[1]);
  return raw.flatMap((element) => {
    if (/^["'`]/.test(element)) return [{ text: element.slice(1, -1), read: true }];
    const name = /^(?:\.\.\.)?(\w+)$/.exec(element)?.[1];
    return (name && declared(code, name)) || [{ text: element, read: false }];
  });
}

function callArguments(code: string, from: number): Arg[] | "passed on" | undefined {
  if (code[from] === "[") return arrayElements(code, from + 1);
  const name = /\w+/y;
  name.lastIndex = from;
  const identifier = name.exec(code)?.[0];
  if (!identifier) return undefined;
  if (insideDockerWrapper(code, from, identifier)) return "passed on";
  return declared(code, identifier);
}

function insideDockerWrapper(code: string, at: number, parameter: string): boolean {
  for (const wrapper of code.matchAll(new RegExp(String.raw`\bfunction\s+docker\s*\(\s*${parameter}\s*\)\s*\{`, "g"))) {
    let end = wrapper.index + wrapper[0].length;
    for (let depth = 1; end < code.length && depth > 0; end++) {
      if (code[end] === "{") depth++;
      else if (code[end] === "}") depth--;
    }
    if (at >= wrapper.index && at < end) return true;
  }
  return false;
}

function blankTemplate(template: string): string {
  let out = "";
  for (let i = 0; i < template.length; i++) {
    if (!template.startsWith("${", i)) {
      out += template[i] === "\n" ? "\n" : " ";
      continue;
    }
    let end = i + 2;
    for (let depth = 1; end < template.length && depth > 0; end++) {
      if (template[end] === "{") depth++;
      else if (template[end] === "}") depth--;
    }
    out += `  ${template.slice(i + 2, end - 1)} `;
    i = end - 1;
  }
  return out;
}

const blank = (string: string) => (string.startsWith("`") ? blankTemplate(string) : `"${" ".repeat(string.length - 2)}"`);

function withoutMessageStrings(code: string): string {
  let out = code;
  for (const call of code.matchAll(MESSAGE)) {
    const literal = new RegExp(STRING, "y");
    for (let i = call.index + call[0].length, depth = 1; depth > 0 && i < code.length; i++) {
      literal.lastIndex = i;
      const string = /["'`]/.test(code[i]) ? literal.exec(code)?.[0] : undefined;
      if (string) {
        if (depth === 1) out = out.slice(0, i) + blank(string) + out.slice(i + string.length);
        i += string.length - 1;
      } else if (code[i] === "(") depth++;
      else if (code[i] === ")") depth--;
    }
  }
  return out;
}

export function imageRefs(file: string, source: string): string[] {
  const isScript = /\.m?[jt]s$/.test(file);
  const code = isScript ? withoutMessageStrings(blankComments(source)) : withoutHashComments(source);
  const refs: string[] = [];
  if (/\.ya?ml$/.test(file)) {
    for (const line of code.split(/\r?\n/)) {
      const value = YAML_IMAGE.exec(line)?.[1];
      if (value && (NAMED.test(value) || value.startsWith("$"))) refs.push(value);
    }
  }
  for (const line of code.replace(/\\\r?\n/g, " ").split(/\r?\n/)) {
    for (const word of line.matchAll(DOCKER_WORD)) {
      const image = dockerImage(shellWords(line, word.index + word[0].length).map((text) => ({ text, read: true })));
      if (image) refs.push(image);
    }
  }
  if (isScript) {
    for (const call of code.matchAll(DOCKER_CALL)) {
      const args = callArguments(code, call.index + call[0].length);
      if (args === "passed on") continue;
      const image = args?.length ? dockerImage(args) : UNREAD;
      if (image) refs.push(image);
    }
  }
  return refs;
}

const DOCKER_HUB_HOSTS = new Set(["docker.io", "index.docker.io", "registry-1.docker.io"]);

export function isDockerHub(ref: string): boolean {
  const [first, ...rest] = ref.split("/");
  const isHost = rest.length > 0 && (/[.:]/.test(first) || first === "localhost");
  return !isHost || DOCKER_HUB_HOSTS.has(first);
}

export function hubPulls(found: { file: string; ref: string }[], yamlSources: string[]): string[] {
  const safe = new Set(
    yamlSources.flatMap((s) =>
      [...withoutHashComments(s).matchAll(IMAGE_VARIABLE)]
        .filter(([, , value]) => NAMED.test(value) && !isDockerHub(value))
        .map(([, name]) => name),
    ),
  );
  const pullsFromHub = (ref: string): boolean => {
    if (!ref.startsWith("$")) return isDockerHub(ref);
    const variable = /^\$(?:(\w+)|\{(\w+)(?::?[-=](.+))?\}|\{\{\s*env\.(\w+)\s*\}\})$/.exec(ref);
    if (!variable) return true;
    const [, bare, braced, fallback, env] = variable;
    return !safe.has(bare ?? braced ?? env) || (fallback !== undefined && pullsFromHub(fallback));
  };
  return found.filter(({ ref }) => pullsFromHub(ref)).map(({ file, ref }) => `${file}: ${ref}`);
}

describe("no CI job pulls an image from Docker Hub", () => {
  test("a bare or docker.io name is Docker Hub; a registry host is not", () => {
    for (const ref of ["postgres:16-alpine", "zricethezav/gitleaks:v8.30.1", "docker.io/library/redis:7"]) {
      assert.equal(isDockerHub(ref), true, ref);
    }
    for (const ref of ["public.ecr.aws/docker/library/postgres:16-alpine", "ghcr.io/gitleaks/gitleaks:v8.30.1"]) {
      assert.equal(isDockerHub(ref), false, ref);
    }
  });

  test("every place an image can be named is read", () => {
    assert.deepEqual(imageRefs("w.yml", "    services:\n      pg:\n        image: postgres:16\n"), ["postgres:16"]);
    assert.deepEqual(imageRefs("w.yml", "    container: node:24\n"), ["node:24"]);
    assert.deepEqual(imageRefs("w.yml", "        image: postgres\n"), ["postgres"]);
    assert.deepEqual(imageRefs("w.yml", "        image: postgres@sha256:ab12\n"), ["postgres@sha256:ab12"]);
    assert.deepEqual(imageRefs("w.yml", "      - uses: docker://alpine:3\n"), ["alpine:3"]);
    assert.deepEqual(imageRefs("w.yml", "    container:\n      image: node:24\n"), ["node:24"]);
    assert.deepEqual(imageRefs("w.yml", 'env:\n  SCAN_IMAGE: "a/b:1"\n'), ["a/b:1"]);
    assert.deepEqual(imageRefs("w.yml", "      - run: docker pull redis:7 -q\n"), ["redis:7"]);
    assert.deepEqual(imageRefs("s.sh", 'docker run --rm -p 5432:5432 -v "$d:/r" mysql:8 x\n'), ["mysql:8"]);
    assert.deepEqual(
      imageRefs("s.mjs", 'import "node:fs";\ndocker(["run", "-d",\n  "-p", `${p}:5432`,\n  "postgres:16-alpine",\n]);\n'),
      ["postgres:16-alpine"],
    );
    assert.deepEqual(imageRefs("s.mjs", 'spawnSync("docker", ["run", "--rm", "node:22-alpine", "node", "-v"]);\n'), [
      "node:22-alpine",
    ]);
    assert.deepEqual(imageRefs("s.mjs", 'docker(["run",\n  "postgres",\n]);\n'), ["postgres"]);
    assert.deepEqual(imageRefs("s.mjs", 'docker(["pull", "-q", IMAGE]);\n'), ["IMAGE"]);
    assert.deepEqual(imageRefs("s.sh", "docker run --rm -e A=1 postgres psql\n"), ["postgres"]);
    assert.deepEqual(imageRefs("s.sh", 'docker run -v "$d:/r" "$X_IMAGE" \\\n  detect\n'), ["$X_IMAGE"]);
    assert.deepEqual(imageRefs("w.yml", "      - run: |\n          docker run --rm \\\n            alpine:3 sh\n"), ["alpine:3"]);
    assert.deepEqual(imageRefs("s.sh", "docker run -dit alpine:3 sh\n"), ["alpine:3"]);
    assert.deepEqual(imageRefs("s.sh", "docker run --no-healthcheck -de A=1 -p5432:5432 -eB postgres:16 x\n"), [
      "postgres:16",
    ]);
    assert.deepEqual(imageRefs("s.sh", "docker run --health-cmd pg_isready postgres:16\n"), ["postgres:16"]);
    assert.deepEqual(imageRefs("s.sh", "docker container run --rm postgres:16\ndocker image pull redis\n"), [
      "postgres:16",
      "redis",
    ]);
    assert.deepEqual(imageRefs("s.mjs", 'docker(["container", "run", "-dit", "postgres:16"]);\n'), ["postgres:16"]);
    assert.deepEqual(imageRefs("s.mjs", 'execSync("docker run --rm postgres psql");\n'), ["postgres"]);
    assert.deepEqual(imageRefs("s.mjs", 'const args = ["run", ...flags, "postgres:16"];\nspawnSync("docker", args);\n'), [
      "...flags",
    ]);
    assert.deepEqual(
      imageRefs("s.mjs", 'const flags = ["-d"];\nconst IMAGE = "ghcr.io/a/b:1";\ndocker(["run", ...flags, IMAGE]);\n'),
      ["ghcr.io/a/b:1"],
    );
    assert.deepEqual(imageRefs("w.yml", "        image: ${{ matrix.pg }}\n"), ["${{ matrix.pg }}"]);
    assert.deepEqual(imageRefs("s.sh", "if command -v docker >/dev/null; then docker run --rm postgres:16; fi\n"), [
      "postgres:16",
    ]);
    assert.deepEqual(imageRefs("w.yml", "      - run: docker info && docker run --rm postgres:16\n"), ["postgres:16"]);
    assert.deepEqual(imageRefs("s.sh", "echo docker up; docker pull redis:7\n"), ["redis:7"]);
    assert.deepEqual(
      imageRefs("s.sh", "docker --context x run a:1\ndocker -H tcp://x run b:1\ndocker --log-level debug -D pull c:1\n"),
      ["a:1", "b:1", "c:1"],
    );
    assert.deepEqual(imageRefs("s.mjs", 'spawnSync("docker", ["--context", "x", "run", "postgres:16"]);\n'), ["postgres:16"]);
    assert.deepEqual(imageRefs("s.mjs", 'execSync("docker run --rm postgres:16"); console.log("ok");\n'), ["postgres:16"]);
    assert.deepEqual(imageRefs("s.mjs", 'console.log(execSync("docker run --rm postgres psql").toString());\n'), [
      "postgres",
    ]);
    assert.deepEqual(
      imageRefs("s.sh", `docker run -e "OPTS=a;b" postgres:16\ndocker run --rm -e 'A=x;y' redis:7\ndocker run -e "A=a&b" b:1\n`),
      ["postgres:16", "redis:7", "b:1"],
    );
    assert.deepEqual(imageRefs("s.mjs", 'throw new Error(`failed: ${execSync("docker run postgres:16")}`);\n'), ["postgres:16"]);
    assert.deepEqual(imageRefs("s.mjs", "console.log(`${execSync('docker run postgres:16')}`);\n"), ["postgres:16"]);
    assert.deepEqual(
      imageRefs("s.mjs", 'throw new Error(`x ${execSync("docker run postgres:16", { env: { ...process.env } })}`);\n'),
      ["postgres:16"],
    );
    for (const source of [
      "execSync(`docker run\n  --rm postgres:16`);\n",
      "spawnSync('docker', buildArgs('postgres:16'));\n",
      "const a = [];\na.push('run', 'postgres:16');\nspawnSync('docker', a);\n",
      'spawnSync("docker", [...base, "run", "postgres:16"]);\n',
      'spawnSync("docker", [cmd, "postgres:16"]);\n',
      'let args = ["version"];\nif (x) args = ["run", "postgres:16"];\nspawnSync("docker", args);\n',
      'const args = ["version"];\nargs.splice(0, 1, "run", "postgres:16");\nspawnSync("docker", args);\n',
      'const args = ["version"];\nargs[0] = "run";\nargs.push("postgres:16");\nspawnSync("docker", args);\n',
      'function docker(args) {\n  return run("docker", args);\n}\nfunction up(args) {\n  return docker(args);\n}\nup(["run", "postgres:16"]);\n',
    ]) {
      assert.deepEqual(imageRefs("s.mjs", source), [UNREAD], source);
    }
    const pinned = `mirror.gcr.io/library/postgres:16-alpine@sha256:${"a".repeat(64)}`;
    assert.deepEqual(imageRefs("s.mjs", `const A = "${pinned}";\nconst B = cacheName(A);\ndocker(["run", B]);\n`), [cacheName(pinned)]);
    assert.deepEqual(imageRefs("s.mjs", 'const A = "a:1";\nconst B = cacheName(A);\ndocker(["run", B]);\n'), ["B"]);
    assert.deepEqual(imageRefs("s.mjs", 'const B = cacheName(A);\ndocker(["run", B]);\n'), ["B"]);
    assert.deepEqual(imageRefs("s.mjs", 'function docker(args) {\n  return run("docker", args);\n}\ndocker(["pull", "a:1"]);\n'), [
      "a:1",
    ]);
    assert.deepEqual(imageRefs("s.mjs", "throw new Error(r.stderr || `docker run failed on port ${port}`);\n"), []);
    assert.deepEqual(imageRefs("s.mjs", 'docker(["ps"]);\nconst u = "localhost:5432";\n'), []);
    assert.deepEqual(imageRefs("s.mjs", 'throw new Error(`docker run failed on port ${port}`);\n'), []);
    assert.deepEqual(imageRefs("s.mjs", 'import "node:fs";\n// docker run "postgres:16"\n'), []);
    assert.deepEqual(imageRefs("s.mjs", '/*\n docker run "postgres:16"\n*/\nrun("docker", ["pull", "a:1"]); // docker pull b:2\n'), ["a:1"]);
    assert.deepEqual(imageRefs("w.yml", "  # image: postgres:16\n"), []);
  });

  const manifest = JSON.parse(read("deploy/runtime.json"));
  const pulledAs = (workflow: Workflow, ref: string) =>
    Object.keys(workflow.jobs).map((job) => outputFromManifest(workflow, job, ref, manifest)).find((image) => image !== undefined) ?? ref;
  const workflows = new Map(workflowFiles().map((name) => [`.github/workflows/${name}`, loadWorkflow(name)]));
  const found = scannedFiles().flatMap((file) =>
    imageRefs(file, read(file)).map((ref) => ({ file, ref: ref.startsWith("${{ needs.") ? pulledAs(workflows.get(file)!, ref) : ref })),
  );

  test("an image a workflow reads from the manifest is judged as the image it is", () => {
    const run = `node -p '"image=" + JSON.parse(require("fs").readFileSync("deploy/runtime.json")).postgresImage' >> "$GITHUB_OUTPUT"`;
    const ref = "${{ needs.scope.outputs.image }}";
    const workflow = { on: {}, jobs: { scope: { outputs: { image: "${{ steps.pg.outputs.image }}" }, steps: [{ id: "pg", run }] }, verify: { needs: "scope" } } };
    assert.equal(pulledAs(workflow, ref), manifest.postgresImage);
    assert.deepEqual(hubPulls([{ file: "w.yml", ref: pulledAs({ on: {}, jobs: { verify: {} } }, ref) }], []), [`w.yml: ${ref}`]);
  });

  test("the scan finds the images CI actually pulls", () => {
    const count = (file: string) => found.filter((f) => f.file === file).length;
    assert.ok(count(".github/workflows/ci.yml") >= 3, "ci.yml: the two Postgres services and the gitleaks image");
    assert.ok(count(".github/workflows/soak.yml") >= 1, "soak.yml: its Postgres service");
    assert.ok(count("scripts/dev-stack.mjs") >= 1, "dev-stack.mjs: the Postgres it runs");
  });

  test("cacheName names a registry host and keeps the digest, so the name it makes is neither Docker Hub nor another image's", () => {
    const digest = "0123456789ab";
    const name = cacheName(`mirror.gcr.io/library/postgres:16-alpine@sha256:${digest}${"c".repeat(52)}`);
    assert.match(name, /^localhost\//);
    assert.equal(isDockerHub(name), false);
    assert.ok(name.includes(digest), name);
  });

  test("an image variable counts only where a workflow sets it", () => {
    const pull = [{ file: "s.sh", ref: "$X_IMAGE" }];
    assert.deepEqual(hubPulls(pull, []), ["s.sh: $X_IMAGE"]);
    assert.deepEqual(hubPulls(pull, ["env:\n  X_IMAGE: ghcr.io/a/b:1\n"]), []);
    assert.deepEqual(hubPulls(pull, ["env:\n  # X_IMAGE: ghcr.io/a/b:1\n"]), ["s.sh: $X_IMAGE"]);
    assert.deepEqual(hubPulls(pull, ["env:\n  X_IMAGE: ${{ vars.X }}\n"]), ["s.sh: $X_IMAGE"]);
    assert.deepEqual(hubPulls(pull, ["env:\n  X_IMAGE: postgres:16\n"]), ["s.sh: $X_IMAGE"]);
    assert.deepEqual(hubPulls([{ file: "w.yml", ref: "${{ env.X_IMAGE }}" }], ['  X_IMAGE: "ghcr.io/a/b:1"\n']), []);
    assert.deepEqual(hubPulls([{ file: "w.yml", ref: "${{ matrix.pg }}" }], []), ["w.yml: ${{ matrix.pg }}"]);
    const safe = ["env:\n  X_IMAGE: ghcr.io/a/b:1\n"];
    const withDefault = (fallback: string) => hubPulls([{ file: "s.sh", ref: `\${X_IMAGE:-${fallback}}` }], safe);
    assert.deepEqual(withDefault("zricethezav/gitleaks:v8"), ["s.sh: ${X_IMAGE:-zricethezav/gitleaks:v8}"]);
    assert.deepEqual(withDefault("ghcr.io/a/b:1"), []);
    assert.deepEqual(hubPulls([{ file: "s.sh", ref: "$(cat image.txt)" }], safe), ["s.sh: $(cat image.txt)"]);
  });

  test("none of them is on Docker Hub", () => {
    const yaml = scannedFiles().filter((f) => /\.ya?ml$/.test(f)).map(read);
    assert.deepEqual(hubPulls(found, yaml), [], "pull Postgres from mirror.gcr.io, anything else from ghcr.io");
  });
});
