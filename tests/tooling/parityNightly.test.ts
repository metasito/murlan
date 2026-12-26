import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { EVERY_WINDOW, LOCALES, LYING, UPRIGHT, windowsOf } from "../e2e/helpers/menuWindows.ts";

const root = path.resolve(import.meta.dirname, "..", "..");
const workflow = parse(readFileSync(path.join(root, ".github/workflows/parity-nightly.yml"), "utf8"));
const steps: { if?: string; run?: string; env?: Record<string, string>; "continue-on-error"?: unknown }[] = Object.values(workflow.jobs as Record<string, { steps: [] }>).flatMap((j) => j.steps);
const scheduled = (outcome: string) => steps.filter((s) => s.if?.includes(`${outcome}()`) && s.if.includes("schedule") && s.run);

// loop-status and the run recap show an open `parity` issue to the owner; one nothing closes never clears.
test("a scheduled green closes the issue a scheduled red opened", () => {
  const [filed] = scheduled("failure");
  const title = /title="([^"]+)"/.exec(filed?.run ?? "")?.[1];
  assert.ok(title, "the failure step names the issue title it files under");
  const [cleared] = scheduled("success");
  assert.ok(cleared, "no step runs on a scheduled success");
  assert.match(cleared.run!, new RegExp(`report-to-tracker\\.sh --close "${title}" parity-green\\.md parity$`, "m"));
});

test("the menus are looked at in every language and window each night, and red when they fail", () => {
  const [step, ...others] = steps.filter((s) => s.env?.[EVERY_WINDOW]);
  assert.ok(step, `no step sets ${EVERY_WINDOW}`);
  assert.equal(others.length, 0);
  for (const locale of LOCALES) assert.deepEqual(windowsOf(locale, step.env), [...LYING, UPRIGHT], locale);
  assert.equal(step.if, "${{ !cancelled() && !inputs.record }}", "it runs after a red pixel run too");
  assert.equal(step["continue-on-error"], undefined);
  assert.match(step.run!, /^npx playwright test --config tests\/e2e\/playwright\.config\.ts [^|;&]*\bmenuFit menuHeight menuSweep$/);
});

test("a pull request takes Albanian through every window, and each other language through one", () => {
  assert.deepEqual(LOCALES.map((locale) => windowsOf(locale, {}).length), [1, 1, LYING.length + 1]);
});
