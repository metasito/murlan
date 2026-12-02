import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { clientSources } from "../helpers/sourceScan.ts";
import { Colors } from "../../lib/tokens.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const NEAR = 20;

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

test("the danger red has one owner: no other hex literal sits near it", () => {
  const danger = channels(Colors.danger);
  const strays: string[] = [];
  for (const [file, text] of clientSources(repoRoot)) {
    text.split("\n").forEach((line, i) => {
      for (const [hex] of line.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
        if (hex.toUpperCase() === Colors.danger.toUpperCase()) {
          if (file !== "lib/tokens.ts") strays.push(`${file}:${i + 1} ${hex}`);
        } else if (channels(hex).every((c, k) => Math.abs(c - danger[k]) <= NEAR)) {
          strays.push(`${file}:${i + 1} ${hex}`);
        }
      }
    });
  }
  assert.deepEqual(strays, [], "route the colour through Colors.danger");
});
