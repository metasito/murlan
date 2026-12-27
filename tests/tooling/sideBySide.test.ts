import assert from "node:assert/strict";
import { test } from "node:test";
import { sideBySide } from "../e2e/helpers/sideBySide.ts";

test("every branch is waited for, and every failure is named", async () => {
  let finished = 0;
  const slow = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    finished++;
    return "slow";
  };
  await assert.rejects(
    sideBySide([
      async () => {
        throw new Error("on phone portrait");
      },
      slow,
      async () => {
        throw new Error("on tablet landscape");
      },
    ]),
    /2 of 3 branches failed: on phone portrait; on tablet landscape/
  );
  assert.equal(finished, 1);
});

test("a wrapped failure names its causes, and every failure is kept as the cause", async () => {
  const portrait = new Error("on phone portrait", {
    cause: new Error("the banner never came", { cause: new Error("the socket closed") }),
  });
  const landscape = new Error("on tablet landscape", { cause: "the page went away" });
  const thrown = await sideBySide([
    async () => {
      throw portrait;
    },
    async () => {
      throw landscape;
    },
  ]).then(
    () => null,
    (error: unknown) => error
  );
  assert.ok(thrown instanceof Error);
  assert.equal(
    thrown.message,
    "2 of 2 branches failed: on phone portrait (caused by: the banner never came; caused by: the socket closed); " +
      "on tablet landscape (caused by: the page went away)"
  );
  assert.ok(thrown.cause instanceof AggregateError);
  assert.deepEqual(thrown.cause.errors, [portrait, landscape]);
});

test("values come back in branch order, and no branches is a failure", async () => {
  assert.deepEqual(await sideBySide([async () => 1, async () => 2]), [1, 2]);
  await assert.rejects(sideBySide([]), /no branches/);
});
