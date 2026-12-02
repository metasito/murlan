import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { clientSources } from "../helpers/sourceScan.ts";
import { Colors } from "../../lib/tokens.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const NEAR = 20;
const LITERAL = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(?:,\s*[\d.]+\s*)?\)/g;

function rgbOf(literal: string): number[] {
  if (literal.startsWith("#")) {
    const h = literal.length === 4 ? [...literal.slice(1)].map((c) => c + c).join("") : literal.slice(1);
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  return (literal.match(/\d+(?:\.\d+)?/g) ?? []).slice(0, 3).map(Number);
}

const danger = rgbOf(Colors.danger);
const nearDanger = (literal: string) => rgbOf(literal).every((c, k) => Math.abs(c - danger[k]) <= NEAR);
const strayIn = (text: string) => [...text.matchAll(LITERAL)].map((m) => m[0]).filter(nearDanger);

test("the scan sees every literal form of a near-danger red", () => {
  const planted = ["#D32F2F", "#D32F2FCC", "#C33", "rgb(211, 47, 47)", "rgba(211,47,47,0.5)"];
  assert.deepEqual(strayIn(planted.map((p) => `x: '${p}'`).join("\n")), planted);
  assert.deepEqual(strayIn("a: '#0E2920', b: 'rgba(255,255,255,0.4)', c: '#fff'"), []);
});

test("the danger red has one owner: no other colour literal sits near it", () => {
  const strays: string[] = [];
  for (const [file, text] of clientSources(repoRoot)) {
    text.split("\n").forEach((line, i) => {
      for (const hit of strayIn(line)) {
        if (file === "lib/tokens.ts" && hit.toUpperCase() === Colors.danger.toUpperCase()) continue;
        strays.push(`${file}:${i + 1} ${hit}`);
      }
    });
  }
  assert.deepEqual(strays, [], "route the colour through Colors.danger");
});
