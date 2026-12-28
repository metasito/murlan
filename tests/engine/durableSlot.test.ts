// tests/engine/durableSlot.test.ts — the two-slot writer behind the offline
// save and the settings document: what a kill, a burst of writes, or a newer
// build's document does to what is stored.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDurableSlot, type SlotStorage } from "../../lib/durableSlot.ts";

const PRIMARY = "doc";
const BACKUP = "doc.bak";
// "newer:…" is a newer build's document; "corrupt" is a torn write; anything
// else is a whole document this build wrote.
const verdict = {
  isProtected: (raw: string) => raw.startsWith("newer:"),
  isTrusted: (raw: string) => raw !== "corrupt" && !raw.startsWith("newer:"),
};

/** In-memory storage whose writes can be held open, to race the slot against itself. */
function fakeStorage(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  const log: string[] = [];
  let held: (() => void)[] | null = null;
  const storage: SlotStorage = {
    getItem: async (key) => data.get(key) ?? null,
    setItem: (key, value) =>
      new Promise<void>((resolve) => {
        const land = () => {
          data.set(key, value);
          log.push(`set ${key}=${value}`);
          resolve();
        };
        if (held) held.push(land);
        else land();
      }),
    removeItem: async (key) => {
      data.delete(key);
      log.push(`remove ${key}`);
    },
  };
  return {
    storage,
    data,
    log,
    holdWrites: () => (held = []),
    releaseWrites: () => {
      const land = held ?? [];
      held = null;
      land.forEach((fn) => fn());
    },
  };
}

/** Lets a queued job reach its first held write before the test releases it. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const slotOf = (storage: SlotStorage) =>
  createDurableSlot(storage, { primary: PRIMARY, backup: BACKUP }, verdict);

test("each overwrite rotates the previous document into the backup", async () => {
  const fake = fakeStorage();
  const slot = slotOf(fake.storage);
  slot.write("one");
  await slot.flush();
  slot.write("two");
  await slot.flush();
  assert.equal(fake.data.get(PRIMARY), "two");
  assert.equal(fake.data.get(BACKUP), "one");
});

test("a burst coalesces behind the in-flight write, and no older value lands last", async () => {
  const fake = fakeStorage({ [PRIMARY]: "zero" });
  const slot = slotOf(fake.storage);
  await slot.read();
  fake.holdWrites();
  slot.write("one");
  slot.write("two");
  slot.write("three");
  await tick();
  fake.releaseWrites();
  await slot.flush();
  // "two" never reached storage; the order that did is oldest to newest.
  assert.deepEqual(fake.log, [
    `set ${BACKUP}=zero`,
    `set ${PRIMARY}=one`,
    `set ${BACKUP}=one`,
    `set ${PRIMARY}=three`,
  ]);
  assert.equal(fake.data.get(PRIMARY), "three");
  assert.equal(fake.data.get(BACKUP), "one");
});

test("a corrupt primary is never rotated over a good backup", async () => {
  const fake = fakeStorage({ [PRIMARY]: "corrupt", [BACKUP]: "good" });
  const slot = slotOf(fake.storage);
  const read = await slot.read();
  assert.equal(read.backup, "good");
  // Healing the primary from the backup, then playing on.
  slot.write("good");
  await slot.flush();
  assert.equal(fake.data.get(PRIMARY), "good");
  assert.equal(fake.data.get(BACKUP), "good");
  slot.write("next");
  await slot.flush();
  assert.equal(fake.data.get(BACKUP), "good");
});

test("a newer build's document is kept: writes and discards are refused", async () => {
  for (const seed of [
    { [PRIMARY]: "newer:save", [BACKUP]: "old" },
    { [PRIMARY]: "old", [BACKUP]: "newer:save" },
  ]) {
    const fake = fakeStorage(seed);
    const slot = slotOf(fake.storage);
    const read = await slot.read();
    assert.equal(read.isProtected, true);
    slot.write("mine");
    slot.discard();
    await slot.flush();
    assert.deepEqual(Object.fromEntries(fake.data), seed);
    assert.deepEqual(fake.log, []);
  }
});

test("a write that races the boot read still cannot overwrite a newer document", async () => {
  const fake = fakeStorage({ [PRIMARY]: "newer:save" });
  const slot = slotOf(fake.storage);
  slot.write("mine");
  slot.discard();
  await slot.flush();
  assert.equal(fake.data.get(PRIMARY), "newer:save");
});

test("discard removes both slots and drops a queued write", async () => {
  const fake = fakeStorage({ [PRIMARY]: "zero", [BACKUP]: "older" });
  const slot = slotOf(fake.storage);
  await slot.read();
  fake.holdWrites();
  slot.write("one");
  slot.write("two");
  slot.discard();
  await tick();
  fake.releaseWrites();
  await slot.flush();
  assert.equal(fake.data.size, 0);
  // A document started after the discard is a fresh primary with no stale backup.
  slot.write("fresh");
  await slot.flush();
  assert.equal(fake.data.get(PRIMARY), "fresh");
  assert.equal(fake.data.has(BACKUP), false);
});

test("a failed backup write does not block the new primary", async () => {
  const fake = fakeStorage({ [PRIMARY]: "zero" });
  const storage: SlotStorage = {
    ...fake.storage,
    setItem: async (key, value) => {
      if (key === BACKUP) throw new Error("storage unavailable");
      return fake.storage.setItem(key, value);
    },
  };
  const slot = slotOf(storage);
  await slot.read();
  slot.write("one");
  await slot.flush();
  assert.equal(fake.data.get(PRIMARY), "one");
});

test("a failed primary write is retried by the next, rotating the same previous document", async () => {
  const fake = fakeStorage({ [PRIMARY]: "zero" });
  let failPrimary = true;
  const storage: SlotStorage = {
    ...fake.storage,
    setItem: async (key, value) => {
      if (key === PRIMARY && failPrimary) throw new Error("storage unavailable");
      return fake.storage.setItem(key, value);
    },
  };
  const slot = slotOf(storage);
  await slot.read();
  slot.write("one");
  await slot.flush();
  assert.equal(fake.data.get(PRIMARY), "zero");
  failPrimary = false;
  slot.write("two");
  await slot.flush();
  assert.equal(fake.data.get(PRIMARY), "two");
  assert.equal(fake.data.get(BACKUP), "zero");
});

test("a run of failed changes is reported once, and the next run after a success is reported again", async () => {
  const fake = fakeStorage();
  let full = true;
  const storage: SlotStorage = {
    ...fake.storage,
    setItem: async (key, value) => {
      if (full) throw new Error("quota exceeded");
      return fake.storage.setItem(key, value);
    },
  };
  const slot = slotOf(storage);
  let reports = 0;
  const stop = slot.onFailure(() => {
    reports++;
    throw new Error("a listener's own fault");
  });
  const change = async (value: string, storageFull: boolean) => {
    full = storageFull;
    slot.write(value);
    await slot.flush();
    return reports;
  };
  assert.equal(await change("one", true), 1);
  assert.equal(await change("two", true), 1, "the same run was reported twice");
  assert.equal(await change("three", false), 1);
  assert.equal(fake.data.get(PRIMARY), "three", "a listener's fault stopped the queue");
  assert.equal(await change("four", true), 2, "a new run went unsaid");
  await change("five", false);
  stop();
  assert.equal(await change("six", true), 2, "told after it stopped listening");
});

test("a refused discard is not reported, and leaves the next failed write to be", async () => {
  const full = async () => {
    throw new Error("storage unavailable");
  };
  const slot = slotOf({ ...fakeStorage({ [PRIMARY]: "one" }).storage, setItem: full, removeItem: full });
  let reports = 0;
  slot.onFailure(() => reports++);
  slot.discard();
  await slot.flush();
  assert.equal(reports, 0, "a match left behind was said to be unsaved");
  slot.write("two");
  await slot.flush();
  assert.equal(reports, 1);
});

test("a change refused to protect a newer build's document is not a failure", async () => {
  const slot = slotOf(fakeStorage({ [PRIMARY]: "newer:doc" }).storage);
  let reports = 0;
  slot.onFailure(() => reports++);
  slot.write("one");
  await slot.flush();
  assert.equal(reports, 0);
});

test("read waits for a queued write, so it never reports the state before it", async () => {
  const fake = fakeStorage();
  const slot = slotOf(fake.storage);
  fake.holdWrites();
  slot.write("one");
  const reading = slot.read();
  await tick();
  fake.releaseWrites();
  assert.equal((await reading).primary, "one");
});
