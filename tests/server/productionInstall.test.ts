// What production installs and runs: the packages the server imports are declared, a production install
// finishes without the dev-only patch tool, and the image is the runtime deploy/runtime.json promises.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { closureOf, serverPackages, SHIPPED } from "../../scripts/assemble-server.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(repoRoot, ...parts), "utf8");
const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string>; dependencies: Record<string, string>; devDependencies: Record<string, string> };
const lock = JSON.parse(read("package-lock.json")) as { packages: Record<string, { dependencies?: Record<string, string> }> };

function inScratch<T>(body: (dir: string) => T): T {
  const dir = mkdtempSync(path.join(tmpdir(), "murlan-production-"));
  try {
    return body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("every package the server imports or resolves is a declared production dependency", async () => {
  const packages = await serverPackages();
  assert.ok(packages.length >= 15, `the bundle names only ${packages.join(", ")}`);
  assert.ok(packages.includes("@shopify/react-native-skia"), "canvasKit.ts resolves skia by name, and the scan no longer sees it");
  assert.deepEqual(packages.filter((name) => !(name in pkg.dependencies)), [], "resolved only by hoisting, or a dev dependency");
  assert.deepEqual(packages.filter((name) => lock.packages[""].dependencies?.[name] !== pkg.dependencies[name]), [], "the lockfile's root disagrees, so npm ci refuses");
});

test("the server's packages come with what they need, and without skia's native libraries", async () => {
  const names = closureOf(await serverPackages()).map((dir) => dir.split(`node_modules${path.sep}`).pop()!.split(path.sep).join("/"));
  for (const name of ["express", "canvaskit-wasm", "pg-protocol", "socket.io-parser"]) assert.ok(names.includes(name), `${name} is missing`);
  assert.deepEqual(names.filter((name) => name.startsWith("react-native-") || name === "expo"), []);
});

test("a needed package that is not installed stops the assembly, and an optional one does not", () => {
  inScratch((dir) => {
    const plant = (name: string, manifest: object) => {
      const at = path.join(dir, "node_modules", name);
      mkdirSync(at, { recursive: true });
      writeFileSync(path.join(at, "package.json"), JSON.stringify({ name, version: "1.0.0", ...manifest }));
    };
    plant("whole", { optionalDependencies: { absent: "1" } });
    plant("broken", { dependencies: { gone: "1" } });
    const from = path.join(dir, "package.json");
    writeFileSync(from, "{}");
    assert.equal(closureOf(["whole"], from).length, 1);
    assert.throws(() => closureOf(["broken"], from), /gone/);
  });
});

test("no patch changes a file the server runs, so an install that skips them serves the same code", async () => {
  const names = closureOf(await serverPackages()).map((dir) => dir.split(`node_modules${path.sep}`).pop()!.split(path.sep).join("/"));
  const files = readdirSync(path.join(repoRoot, "patches")).flatMap((patch) => [...read("patches", patch).matchAll(/^diff --git a\/node_modules\/(\S+)/gm)].map(([, file]) => file));
  assert.ok(files.length >= 5, `only ${files.length} patched files read`);
  assert.deepEqual(files.filter((file) => names.some((name) => file.startsWith(`${name}/`)) && !file.startsWith("@shopify/react-native-skia/apple/")), []);
});

test("an install without dev dependencies skips the patches, and one with them applies them", () => {
  assert.equal(pkg.scripts.postinstall, "node scripts/postinstall.mjs");
  assert.ok(readdirSync(path.join(repoRoot, "patches")).length > 0);
  assert.ok("patch-package" in pkg.devDependencies, "absent, postinstall would skip the patches everywhere");
  inScratch((dir) => {
    mkdirSync(path.join(dir, "scripts"));
    cpSync(path.join(repoRoot, "scripts", "postinstall.mjs"), path.join(dir, "scripts", "postinstall.mjs"));
    const install = () => spawnSync(process.execPath, ["scripts/postinstall.mjs"], { cwd: dir, encoding: "utf8" });
    const production = install();
    assert.equal(production.status, 0, production.stderr);
    assert.match(production.stdout, /not applied/);

    const tool = path.join(dir, "node_modules", "patch-package");
    mkdirSync(tool, { recursive: true });
    writeFileSync(path.join(tool, "package.json"), '{ "name": "patch-package", "version": "8.0.0" }');
    writeFileSync(path.join(tool, "index.js"), "process.exit(7);");
    assert.equal(install().status, 7, "a patch that no longer applies must fail the install");
  });
});

test("the image runs deploy/runtime.json's Node as an unprivileged user, and node itself takes SIGTERM", () => {
  const dockerfile = read("Dockerfile");
  const images = [...dockerfile.matchAll(/^FROM (\S+)/gm)].map(([, image]) => image);
  assert.equal(images.length, 2);
  assert.equal(images[0], images[1], "the build and the runtime are not the same Node");
  const major = /^mirror\.gcr\.io\/library\/node:(\d+)[\w.-]*@sha256:[0-9a-f]{64}$/.exec(images[0])?.[1];
  assert.equal(Number(major), JSON.parse(read("deploy", "runtime.json")).node);

  const runtime = dockerfile.slice(dockerfile.lastIndexOf("\nFROM "));
  assert.match(runtime, /^ENV NODE_ENV=production$/m);
  assert.match(runtime, /^USER node$/m);
  assert.match(runtime, /^CMD \["node", "server_dist\/index\.mjs"\]$/m, "under a shell or npm, SIGTERM never reaches the server");
  assert.deepEqual(runtime.match(/^COPY .*$/gm), ["COPY --from=build /app ."], "the image holds something assemble-server.mjs did not put there");
  assert.doesNotMatch(runtime, /^RUN /m);
});

test("the build context is an allowlist that holds what the image ships and what the server is built from", async () => {
  const lines = read(".dockerignore").split("\n").filter((line) => line && !line.startsWith("#"));
  assert.equal(lines[0], "*");
  const kept = lines.filter((line) => line.startsWith("!")).map((line) => line.slice(1));
  for (const built of SHIPPED.filter((file) => !["server_dist", "dist", "sourcemaps"].includes(file))) assert.ok(kept.includes(built), `${built} never reaches the build`);
  const { metafile } = await build({ entryPoints: [path.join(repoRoot, "server", "index.ts")], absWorkingDir: repoRoot, bundle: true, write: false, metafile: true, platform: "node", format: "esm", packages: "external" });
  const sources = Object.keys(metafile.inputs);
  assert.ok(sources.length > 100, `only ${sources.length} server sources read`);
  assert.deepEqual(sources.filter((file) => !kept.some((entry) => file === entry || file.startsWith(`${entry}/`))), [], "the image cannot build the server without these");
  assert.ok(lines.indexOf("**/.env*") > lines.lastIndexOf(`!${kept.at(-1)}`), "a later exception would let an env file back in");
});

test("the README and the runbook build the web app before the server that serves it", () => {
  const sections = { "README.md": "## Deploying it", "docs/DEPLOY-RUNBOOK.md": "## Before a destructive schema change" };
  for (const [file, heading] of Object.entries(sections)) {
    const text = read(file);
    assert.ok(text.includes(`${heading}\n`), `${file} has no "${heading}"`);
    const section = text.slice(text.indexOf(`${heading}\n`)).split(/\n## /)[0];
    assert.match(section, /npm run expo:web:build && npm run server:build/, file);
  }
  for (const script of ["expo:web:build", "server:build", "server:prod"]) assert.ok(pkg.scripts[script], `package.json has no ${script}`);
});
