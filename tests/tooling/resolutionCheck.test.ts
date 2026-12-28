// tests/tooling/resolutionCheck.test.ts — a picture shipped below the pixels
// it is drawn at is blur a player sees and no test caught: drawn width times
// scale against shipped pixels, with sub-3x allowed only as named debt.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkResolution,
  checkTree,
  NAMED_ENTRIES,
  variantEntries,
} from "../../tools/ci/resolutionCheck.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function webp(width: number, height: number): Buffer {
  const buf = Buffer.alloc(30);
  buf.write("RIFF", 0);
  buf.write("WEBP", 8);
  buf.write("VP8X", 12);
  buf.writeUIntLE(width - 1, 24, 3);
  buf.writeUIntLE(height - 1, 27, 3);
  return buf;
}

function fixture(files: Record<string, Buffer>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "murlan-res-"));
  for (const [rel, contents] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), contents);
  }
  return dir;
}

describe("the resolution checker", () => {
  test("the committed tree passes, over every scale-variant family it ships", () => {
    const images = path.join(ROOT, "assets", "images");
    const { problems, checked } = checkTree(images);
    assert.deepEqual(problems, []);
    const scaled = readdirSync(images, { recursive: true, encoding: "utf8" }).filter((file) => /@\d+x\.\w+$/.test(file));
    const families = new Set(scaled.map((file) => file.replace(/@\d+x(?=\.\w+$)/, "")));
    assert.ok(families.size > 0, "no picture is kept in several scales, so nothing was checked");
    assert.equal(checked, families.size + NAMED_ENTRIES.length);
  });

  test("a family whose largest copy is @2x is sub-3x and fails unnamed", () => {
    const dir = fixture({ "a.webp": webp(70, 98), "a@2x.webp": webp(140, 196) });
    try {
      const { problems } = checkTree(dir);
      assert.match(problems.join("\n"), /a@2x\.webp.*140px.*210px/);
      const named = checkTree(dir, { debt: [{ file: "a@2x.webp", reason: "source art is 2x" }] });
      assert.deepEqual(named.problems, []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("an @3x copy smaller than 3x its base fails; an orphan variant fails", () => {
    const dir = fixture({
      "a.webp": webp(70, 98),
      "a@3x.webp": webp(180, 252),
      "b@3x.webp": webp(210, 294),
    });
    try {
      const problems = checkTree(dir).problems.join("\n");
      assert.match(problems, /a@3x\.webp.*180px.*210px/);
      assert.match(problems, /b@3x\.webp.*no base/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("manifest entries: drawn x scale against shipped, debt named or it fails", () => {
    const sizes = new Map([["hero.webp", 605], ["icon.webp", 1024]]);
    const read = (file: string) => sizes.get(file) ?? null;
    const entries = [
      { file: "hero.webp", drawnWidthPt: 300 },
      { file: "icon.webp", drawnWidthPt: 256 },
    ];
    assert.match(checkResolution(entries, [], read).join("\n"), /hero\.webp.*605px.*900px/);
    assert.deepEqual(
      checkResolution(entries, [{ file: "hero.webp", reason: "re-export pending" }], read),
      [],
    );
  });

  test("stale debt, unknown debt and an empty manifest all fail (the floor)", () => {
    const read = () => 1024;
    const entries = [{ file: "icon.webp", drawnWidthPt: 256 }];
    assert.match(
      checkResolution(entries, [{ file: "icon.webp", reason: "was small" }], read).join("\n"),
      /icon\.webp.*debt.*meets/,
    );
    assert.match(
      checkResolution(entries, [{ file: "ghost.webp", reason: "?" }], read).join("\n"),
      /ghost\.webp.*no entry/,
    );
    assert.match(checkResolution([], [], read).join("\n"), /nothing was checked/);
    assert.match(
      checkResolution([{ file: "gone.webp", drawnWidthPt: 10 }], [], () => null).join("\n"),
      /gone\.webp.*cannot read/,
    );
  });

  test("variantEntries derives drawn width from the base copy, not a typed number", () => {
    const dir = fixture({ "a.webp": webp(70, 98), "a@3x.webp": webp(210, 294), "plain.webp": webp(9, 9) });
    try {
      assert.deepEqual(variantEntries(dir), {
        entries: [{ file: "a@3x.webp", drawnWidthPt: 70 }],
        problems: [],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("unmeasured pictures do not pass unseen", () => {
  test("an @4x variant and an unmeasured format both fail", () => {
    const dir = fixture({ "a.webp": webp(100, 100), "a@4x.webp": webp(400, 400) });
    try {
      assert.match(checkTree(dir).problems.join("\n"), /@4x is not a scale/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
    const dir2 = fixture({ "a.webp": webp(100, 100), "a@3x.webp": webp(300, 300), "big.avif": Buffer.alloc(1000) });
    try {
      assert.throws(() => checkTree(dir2), /not a measured picture format/);
    } finally { rmSync(dir2, { recursive: true, force: true }); }
  });
});
