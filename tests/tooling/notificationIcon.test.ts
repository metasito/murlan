// Android draws a notification's small icon from its alpha alone and tints it with the configured
// colour, so any opaque colour in the file renders as a blank square in the status bar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { Colors } from "../../lib/tokens.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function notificationsPlugin(): { icon?: string; color?: string } {
  const plugins: unknown[] = JSON.parse(readFileSync(path.join(repoRoot, "app.json"), "utf8")).expo.plugins;
  const entry = plugins.find((p) => p === "expo-notifications" || (Array.isArray(p) && p[0] === "expo-notifications"));
  assert.ok(entry, "app.json no longer lists expo-notifications");
  assert.ok(Array.isArray(entry) && entry[1], "expo-notifications is configured without options, so Android gets no small icon");
  return entry[1];
}

/** Pixels whose colour is not white, and how many are fully transparent and fully opaque. */
function census(data: Buffer) {
  let coloured = 0, clear = 0, solid = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] !== 255 || data[i + 1] !== 255 || data[i + 2] !== 255) coloured++;
    if (data[i + 3] === 0) clear++;
    if (data[i + 3] === 255) solid++;
  }
  return { coloured, clear, solid };
}

test("the notification tint is the theme's gold", () => {
  assert.equal(notificationsPlugin().color, Colors.gold);
});

test("the notification icon is white on transparent, with the shape in its alpha", () => {
  const { icon } = notificationsPlugin();
  assert.ok(icon, "expo-notifications has no icon");
  const file = path.join(repoRoot, icon);
  assert.ok(existsSync(file), `${icon} does not exist`);
  const png = PNG.sync.read(readFileSync(file));
  assert.equal(png.colorType, 6, "the icon must be RGBA");
  const { coloured, clear, solid } = census(png.data);
  assert.equal(coloured, 0, "every pixel's colour must be white; only alpha carries the shape");
  assert.ok(clear > 0 && solid > 0, "an icon with no transparent or no opaque pixel draws no shape");
});

test("a coloured or shapeless icon is what that check reports", () => {
  const grey = Buffer.from([128, 128, 128, 255, 255, 255, 255, 0]);
  assert.deepEqual(census(grey), { coloured: 1, clear: 1, solid: 1 });
  const square = Buffer.from([255, 255, 255, 255, 255, 255, 255, 255]);
  assert.deepEqual(census(square), { coloured: 0, clear: 0, solid: 2 });
});
