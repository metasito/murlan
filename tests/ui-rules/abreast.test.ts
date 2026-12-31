import { test } from "node:test";
import assert from "node:assert/strict";
import { widthAbreast } from "../../components/abreast.ts";

test("what stands abreast fits its row as a phone adds it up, digit by digit in single precision", () => {
  for (let room = 200; room <= 1400; room += 0.25) {
    for (const count of [2, 3, 4, 5, 6]) {
      for (const gap of [8, 12, 12.6]) {
        const w = Math.fround(widthAbreast(room, count, gap));
        let line = 0;
        for (let i = 0; i < count; i++) line = Math.fround(line + Math.fround(w + (i ? Math.fround(gap) : 0)));
        assert.ok(line <= Math.fround(room), `${count} in ${room} with ${gap} between come to ${line}`);
        assert.ok(room - line < 0.1, `${count} in ${room} leave ${room - line} unused`);
      }
    }
  }
});
