/**
 * Whether a change needs the Android and iOS compiles, for `scope.mjs`, which runs before any
 * `npm ci`: no package is imported here. The native projects are generated from app config (CNG).
 */
import { isDeepStrictEqual } from "node:util";
import { reaches } from "./scopeOf.mjs";

const nativeInputs = (text) => {
  try {
    const { dependencies, expo, reanimated, worklets } = JSON.parse(text);
    return { dependencies: dependencies ?? {}, autolinking: expo?.autolinking, reanimated, worklets };
  } catch {
    return null;
  }
};

const NATIVE_SOURCE = /(^|\/)(ios|android|apple|cpp)\/|\.(mm|m|h|hpp|c|cpp|swift|java|kt|gradle|podspec)$/;

const unquote = (p) => (p.startsWith('"') ? p.slice(1, -1).replace(/\\([0-7]{3}|.)/g, (_, e) => (e.length === 3 ? "_" : e)) : p);

// git quotes a path with special characters, and leaves one with spaces bare.
const headerPaths = (rest) => rest.split(/ (?="?b\/)/).map((p) => unquote(p).replace(/^[ab]\//, ""));

const patchIsNative = (text) => {
  if (text === null) return true;
  const headers = [...text.matchAll(/^diff --git (.+?)\r?$/gm)];
  return headers.length === 0 || headers.some((m) => headerPaths(m[1]).some((p) => NATIVE_SOURCE.test(p)));
};

export const patchReader = (show, base) => (f) => {
  for (const rev of ["HEAD", base]) {
    try {
      return show(rev, f);
    } catch {
      continue;
    }
  }
  return null;
};

/**
 * The table's `compile` rows, and the two files whose content decides: a patch by what it patches,
 * package.json by its dependencies and native settings.
 * @param {(file: string) => string | null} [readPatch]
 */
export function needsNative(changed, before, after, readPatch = () => null) {
  if (changed.some((f) => reaches(f, "compile"))) return true;
  if (changed.some((f) => f.startsWith("patches/") && patchIsNative(readPatch(f)))) return true;
  if (!changed.includes("package.json")) return false;
  const [a, b] = [nativeInputs(before), nativeInputs(after)];
  return !a || !b || !isDeepStrictEqual(a, b);
}
