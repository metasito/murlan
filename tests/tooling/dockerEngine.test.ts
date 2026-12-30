import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { ensureEngine, dockerDesktopPaths, dockerInfo, pullImage } from "../../scripts/dev/dockerEngine.mjs";

const probe = (upAfter: number) => { let n = 0; return () => ++n > upAfter; };
const base = (o: Record<string, unknown> = {}) => {
  const launched: string[] = []; let slept = 0;
  const opts = { engineUp: probe(0), exists: () => true, launch: (p: string) => launched.push(p), sleep: () => slept++, platform: "win32", paths: ["A", "B"], budgetMs: 30_000, stepMs: 5_000, ...o };
  return { opts, launched, slept: () => slept };
};

describe("ensureEngine", () => {
  test("an engine already up launches nothing", () => {
    const t = base({ engineUp: () => true });
    assert.equal(ensureEngine(t.opts as never), "up");
    assert.deepEqual(t.launched, []);
  });
  test("a down engine launches the first existing path once and waits for it", () => {
    const t = base({ engineUp: probe(3), exists: (p: string) => p === "B" });
    assert.equal(ensureEngine(t.opts as never), "started");
    assert.deepEqual(t.launched, ["B"]);
  });
  test("no Docker Desktop on disk names every path tried", () => {
    const t = base({ engineUp: () => false, exists: () => false });
    assert.throws(() => ensureEngine(t.opts as never), /A, B/);
  });
  test("an engine that never comes up gives up at the budget, not later", () => {
    const t = base({ engineUp: () => false });
    assert.throws(() => ensureEngine(t.opts as never), /within 30s/);
    assert.equal(t.slept(), 5, "a sixth sleep would leave no time for the probe after it");
  });
  test("off Windows it says to start the engine and launches nothing", () => {
    const t = base({ engineUp: () => false, platform: "linux" });
    assert.throws(() => ensureEngine(t.opts as never), /not running/);
    assert.deepEqual(t.launched, []);
  });
  const answers = (...said: unknown[]) => {
    const asked: number[] = [];
    let n = 0;
    return { asked, engineUp: (ms: number) => (asked.push(ms), said[Math.min(n++, said.length - 1)]) };
  };
  test("a slow probe is not a down engine: nothing is launched, and it is asked again for longer", () => {
    const a = answers("slow", true);
    const t = base({ engineUp: a.engineUp, budgetMs: 180_000 });
    assert.equal(ensureEngine(t.opts as never), "up");
    assert.deepEqual(t.launched, []);
    assert.equal(a.asked.length, 2);
    assert.ok(a.asked[1] > a.asked[0], `asked ${a.asked}`);
  });
  test("an engine that stays slow is waited out within the budget, never launched again", () => {
    const a = answers("slow");
    const t = base({ engineUp: a.engineUp, budgetMs: 180_000 });
    assert.throws(() => ensureEngine(t.opts as never), /did not answer/);
    assert.deepEqual(t.launched, []);
    assert.ok(a.asked.length < 6, `asked ${a.asked.length} times`);
  });
  test("sleeps and slow probes together never spend more than the budget", () => {
    for (const budgetMs of [30_000, 100_000, 180_000, 181_000]) {
      for (const said of [["slow"], [false], ["slow", false], [false, "slow"]]) {
        const a = answers(...said);
        let spent = 0;
        const engineUp = (ms: number) => {
          const up = a.engineUp(ms);
          if (up === "slow") spent += ms;
          return up;
        };
        const t = base({ engineUp, sleep: (ms: number) => (spent += ms), budgetMs });
        assert.throws(() => ensureEngine(t.opts as never));
        assert.ok(spent <= budgetMs, `${said} over ${budgetMs}: spent ${spent}`);
        assert.ok(a.asked.every((ms) => ms > 0), `a probe with no time: ${a.asked}`);
      }
    }
  });
  test("slow, then known down, launches once", () => {
    const t = base({ engineUp: answers("slow", false, false, true).engineUp, budgetMs: 180_000 });
    assert.equal(ensureEngine(t.opts as never), "started");
    assert.deepEqual(t.launched, ["A"]);
  });
  test("docker info timing out or killed reads as slow; a quick failure as down", () => {
    const up = (r: object) => dockerInfo(() => r as never)(15_000);
    assert.equal(up({ status: 0 }), true);
    assert.equal(up({ status: 1 }), false);
    assert.equal(up({ status: null, error: { code: "ENOENT" } }), false);
    assert.equal(up({ status: null, signal: "SIGTERM", error: { code: "ETIMEDOUT" } }), "slow");
    assert.equal(up({ status: null, signal: "SIGKILL" }), "slow");
  });
  test("LOCALAPPDATA's install is tried first", () => {
    assert.match(dockerDesktopPaths({ LOCALAPPDATA: "L", ProgramFiles: "P" } as never)[0], /^L\\Programs\\DockerDesktop\\Docker Desktop\.exe$/);
  });
});

describe("pullImage", () => {
  const THROTTLED = { status: 1, stderr: "docker: toomanyrequests: Rate exceeded\n" };
  const pulls = (...said: object[]) => {
    let n = 0;
    return { pull: () => said[Math.min(n++, said.length - 1)] as never, count: () => n };
  };
  test("an image already present is not pulled", () => {
    const p = pulls({ status: 0 });
    assert.equal(pullImage({ present: () => true, pull: p.pull, sleep: () => {} }), "present");
    assert.equal(p.count(), 0);
  });
  test("a throttled pull is retried after a growing, jittered wait", () => {
    const p = pulls(THROTTLED, THROTTLED, { status: 0 });
    const slept: number[] = [];
    const result = pullImage({ present: () => false, pull: p.pull, sleep: (ms: number) => slept.push(ms), random: () => 0.5, delaysMs: [100, 400] });
    assert.equal(result, "pulled");
    assert.deepEqual(slept, [150, 600]);
  });
  test("a pull still throttled after every retry fails with the registry's message", () => {
    const p = pulls(THROTTLED);
    assert.throws(() => pullImage({ present: () => false, pull: p.pull, sleep: () => {}, delaysMs: [1, 1] }), /Rate exceeded/);
    assert.equal(p.count(), 3);
  });
  test("a layer fetch that broke mid-pull is retried", () => {
    const BROKEN = { status: 1, stderr: "failed to copy: httpReadSeeker: failed open: could not fetch content descriptor sha256:a239 (application/vnd.oci.image.layer.v1.tar+gzip) from remote: not found\n" };
    const p = pulls(BROKEN, { status: 0 });
    assert.equal(pullImage({ present: () => false, pull: p.pull, sleep: () => {}, delaysMs: [1] }), "pulled");
    assert.equal(p.count(), 2);
  });
  test("any other failure is not retried", () => {
    const p = pulls({ status: 1, stderr: "manifest unknown" });
    assert.throws(() => pullImage({ present: () => false, pull: p.pull, sleep: () => {} }), /manifest unknown/);
    assert.equal(p.count(), 1);
  });
});
