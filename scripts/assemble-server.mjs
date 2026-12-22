/**
 * Everything production runs, in one directory: both builds, the files the server reads beside them,
 * and the server's own packages out of the installed tree, at the versions the lockfile put there.
 * The Expo app's packages, 1.5 GB of them, stay behind.
 *
 *   npm run expo:web:build && npm run server:build && node scripts/assemble-server.mjs <dir>
 *   cd <dir> && NODE_ENV=production node server_dist/index.mjs
 */
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { findPackageJSON, isBuiltin } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isInvokedDirectly } from "./lib/entry.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

/** What the server reads from its working directory, or from beside `server_dist/`. */
export const SHIPPED = ["server_dist", "dist", "sourcemaps", "assets", "docs/PRIVACY.md", "docs/TERMS.md"];

const packageOf = (/** @type {string} */ specifier) => specifier.split("/", specifier.startsWith("@") ? 2 : 1).join("/");
/** Skia's native libraries, 700 MB of iOS and Android: the server takes only its CanvasKit. */
const NATIVE_ONLY = /^react-native-/;
const RESOLVED = /createRequire\(import\.meta\.url\)\.resolve\("([^"]+)"\)/g;

/**
 * The packages the server imports, or resolves by name at boot as it does skia's CanvasKit.
 * @param {string} entry the server's source entry, or its bundle
 */
export async function serverPackages(entry = path.join(ROOT, "server", "index.ts")) {
  const { metafile, outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, metafile: true, platform: "node", format: "esm", packages: "external", logLevel: "error" });
  const imported = Object.values(metafile.outputs).flatMap((o) => o.imports.filter((i) => i.external && !isBuiltin(i.path)).map((i) => i.path));
  const resolved = [...outputFiles[0].text.matchAll(RESOLVED)].map(([, specifier]) => specifier);
  return [...new Set([...imported, ...resolved].map(packageOf))].sort();
}

/**
 * The directory of every package `names` need at runtime, themselves included, as Node resolves each
 * from the package that asks for it. A peer is its owner's to name, and an absent optional one is absent.
 * @param {string[]} names
 */
export function closureOf(names, from = path.join(ROOT, "package.json")) {
  /** @type {Set<string>} */
  const found = new Set();
  const visit = (/** @type {string} */ name, /** @type {string} */ asker, optional = false) => {
    let manifest;
    try {
      manifest = findPackageJSON(name, pathToFileURL(asker));
    } catch (err) {
      if (!optional) throw err;
    }
    if (!manifest) {
      if (optional) return;
      throw new Error(`${name} is not installed, and ${asker} needs it`);
    }
    if (found.has(path.dirname(manifest))) return;
    found.add(path.dirname(manifest));
    const { dependencies = {}, optionalDependencies = {} } = JSON.parse(readFileSync(manifest, "utf8"));
    for (const dependency of Object.keys(dependencies).filter((d) => !NATIVE_ONLY.test(d))) visit(dependency, manifest, dependency in optionalDependencies);
    for (const dependency of Object.keys(optionalDependencies)) visit(dependency, manifest, true);
  };
  for (const name of names) visit(name, from);
  return [...found].sort();
}

/** A package's path from the tree's outermost `node_modules`, so a nested version stays nested. */
const placeOf = (/** @type {string} */ dir) => dir.slice(dir.indexOf(`${path.sep}node_modules${path.sep}`) + 1);

/** @param {string} out an absent or empty directory */
export async function assemble(out) {
  if (existsSync(out) && readdirSync(out).length > 0) throw new Error(`${out} is not empty`);
  for (const file of SHIPPED) {
    if (!existsSync(path.join(ROOT, file))) throw new Error(`${file} is missing: run npm run expo:web:build and npm run server:build first`);
  }
  mkdirSync(out, { recursive: true });
  for (const file of SHIPPED) cpSync(path.join(ROOT, file), path.join(out, file), { recursive: true });
  const packages = closureOf(await serverPackages(path.join(ROOT, "server_dist", "index.mjs")));
  // A nested node_modules is copied by its own entries, so none this server does not need comes with its owner.
  for (const dir of packages) {
    cpSync(dir, path.join(out, placeOf(dir)), { recursive: true, dereference: true, filter: (src) => !path.relative(dir, src).split(path.sep).includes("node_modules") });
  }
  return packages.length;
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const out = process.argv[2];
  if (!out) {
    console.error("usage: node scripts/assemble-server.mjs <dir>");
    process.exit(1);
  }
  console.log(`Assembled ${path.resolve(out)} with ${await assemble(path.resolve(out))} packages.`);
}
