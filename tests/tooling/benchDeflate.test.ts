// tests/tooling/benchDeflate.test.ts — the deflate bench measures payloads
// the size it claims, and its decision rule can say no.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { DEFLATE_RULE, decideDeflate, representativePayload } from "../../scripts/bench/bench-deflate.mjs";

test("representative payloads land at the size the rule is judged at", () => {
  for (const target of [1536, 2048, 2560]) {
    const payload = representativePayload(target, 7);
    assert.ok(payload.length >= target && payload.length < target + 400, `${target}: got ${payload.length}`);
    const parsed = JSON.parse(payload.toString("utf8"));
    assert.equal(parsed.players.length, 4);
    assert.equal(parsed.players[0].hand.length, 13);
  }
  assert.notDeepEqual(representativePayload(2048, 1), representativePayload(2048, 2), "seeds must differ");
});

test("state-shaped JSON actually compresses (the bench is not measuring noise)", () => {
  const payload = representativePayload(2048, 3);
  const wire = deflateRawSync(payload, { level: 3 }).length;
  assert.ok(wire < payload.length * 0.65, `wire ${wire} of ${payload.length}`);
});

test("the decision rule refuses on saving, on CPU, and never says adopt", () => {
  assert.equal(decideDeflate({ wireSavingPct: 20, cpuMsPerMessage: 0.01 }).verdict, "no");
  assert.equal(decideDeflate({ wireSavingPct: 60, cpuMsPerMessage: 0.2 }).verdict, "no");
  const candidate = decideDeflate({
    wireSavingPct: DEFLATE_RULE.minWireSavingPct,
    cpuMsPerMessage: DEFLATE_RULE.maxCpuMsPerMessage,
  });
  assert.equal(candidate.verdict, "candidate");
  assert.match(candidate.reasons[0]!, /load run/);
  // A measurement that produced no number is a "no", never a candidate:
  // NaN fails both comparisons above if they are not guarded.
  assert.equal(decideDeflate({ wireSavingPct: Number.NaN, cpuMsPerMessage: 0.01 }).verdict, "no");
  assert.equal(decideDeflate({ wireSavingPct: 60, cpuMsPerMessage: Number.NaN }).verdict, "no");
});
