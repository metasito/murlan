// One stored document, kept in two slots so a torn write cannot take it.
//
// The primary is what a boot reads; the backup is the previous primary,
// rotated in before each overwrite. A kill mid-write can corrupt at most the
// slot being written, so the boot falls back to the backup and loses at most
// the last change instead of the document. AsyncStorage has no rename, so
// rotation is the atomicity the platform allows: two single-key writes, the
// backup first, the primary last — every intermediate state holds at least
// one whole document.
//
// Writes are serialized and coalesced: the first starts at once (no debounce
// window for a kill to fall into), and while one is in flight only the latest
// queued value survives, so a burst of changes costs two writes and an older
// value can never land after a newer one. A discard queues behind the same
// barrier and drops any queued write, so leaving a game cannot be undone by
// a write that was still in flight.
//
// A document a newer build wrote is protected: once either slot holds one,
// writes and discards are refused and both slots are kept untouched for the
// build that wrote them — the server's `newer` policy
// (shared/persistedEnvelope.ts) on the client. The verdicts are the caller's
// codec, consulted only when storage is first read, never per write.

export interface SlotStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface SlotVerdict {
  /** Written by a newer build: keep both slots, refuse every change. */
  isProtected(raw: string): boolean;
  /** Whole enough to rotate into the backup; a corrupt primary never evicts a good backup. */
  isTrusted(raw: string): boolean;
}

export interface SlotRead {
  primary: string | null;
  backup: string | null;
  /** Either slot holds a newer build's document, so this slot refuses changes. */
  isProtected: boolean;
}

export interface DurableSlot {
  /** Both slots as stored, after any queued change has landed. Primes the writer. */
  read(): Promise<SlotRead>;
  /** What a read the caller already made found, adopted as the stored state. */
  prime(primary: string | null, backup: string | null): void;
  /** Queues a value; a burst collapses to the latest. Fire-and-forget, like the writes it replaces. */
  write(value: string): void;
  /** Queues removing both slots, dropping any queued write. Refused while protected. */
  discard(): void;
  /** Resolves when nothing is in flight or queued. */
  flush(): Promise<void>;
  /** Hears the first write of a run storage refused, and nothing more until a change lands; a refused discard is not told. Returns the unsubscribe. */
  onFailure(listener: () => void): () => void;
}

type Job = { kind: "write"; value: string } | { kind: "discard" };

export function createDurableSlot(
  storage: SlotStorage,
  keys: { primary: string; backup: string },
  verdict: SlotVerdict
): DurableSlot {
  let known = false;
  let isProtected = false;
  let lastPrimary: string | null = null;
  let primaryTrusted = false;
  let running = false;
  let pending: Job | null = null;
  let waiters: (() => void)[] = [];
  let failing = false;
  const listeners = new Set<() => void>();

  function prime(primary: string | null, backup: string | null): void {
    known = true;
    isProtected =
      (primary !== null && verdict.isProtected(primary)) ||
      (backup !== null && verdict.isProtected(backup));
    lastPrimary = primary;
    primaryTrusted = primary !== null && verdict.isTrusted(primary);
  }

  // Before the first change the stored state must be known, or a write that
  // races the boot read could overwrite a newer build's document before
  // anyone has seen it. A failed read leaves the slot unknown — the change
  // proceeds unprotected, as writes always have when storage is unavailable,
  // and the next change tries the read again.
  async function ensureKnown(): Promise<void> {
    if (known) return;
    try {
      const [primary, backup] = await Promise.all([
        storage.getItem(keys.primary),
        storage.getItem(keys.backup),
      ]);
      prime(primary, backup);
    } catch {
      // Proceed: refusing to save at all because the guard read failed would
      // lose more than it protects.
    }
  }

  async function perform(job: Job): Promise<void> {
    await ensureKnown();
    if (isProtected) return;
    if (job.kind === "discard") {
      // Backup first: a kill between the two leaves the primary, the state
      // every boot already handles, never a backup resurrecting a document
      // the player deliberately left. Both are attempted even if one fails.
      let failure: unknown = null;
      for (const key of [keys.backup, keys.primary]) {
        try {
          await storage.removeItem(key);
          if (key === keys.primary) {
            lastPrimary = null;
            primaryTrusted = false;
          }
        } catch (error) {
          failure ??= error;
        }
      }
      if (failure) throw failure;
      return;
    }
    if (primaryTrusted && lastPrimary !== null && lastPrimary !== job.value) {
      try {
        await storage.setItem(keys.backup, lastPrimary);
      } catch {
        // The new value matters more than the copy of the old one.
      }
    }
    await storage.setItem(keys.primary, job.value);
    lastPrimary = job.value;
    primaryTrusted = true;
  }

  function drain(): void {
    if (running) return;
    const job = pending;
    if (!job) {
      const settled = waiters;
      waiters = [];
      settled.forEach((resolve) => resolve());
      return;
    }
    pending = null;
    running = true;
    perform(job)
      .then(
        () => {
          failing = false;
        },
        () => {
          if (failing || job.kind === "discard") return;
          failing = true;
          listeners.forEach((tell) => tell());
        }
      )
      .catch(() => {})
      .finally(() => {
        running = false;
        drain();
      });
  }

  function enqueue(job: Job): void {
    pending = job;
    drain();
  }

  return {
    async read(): Promise<SlotRead> {
      await new Promise<void>((resolve) => {
        waiters.push(resolve);
        drain();
      });
      const [primary, backup] = await Promise.all([
        storage.getItem(keys.primary),
        storage.getItem(keys.backup),
      ]);
      prime(primary, backup);
      return { primary, backup, isProtected };
    },
    prime,
    write: (value) => enqueue({ kind: "write", value }),
    discard: () => enqueue({ kind: "discard" }),
    flush: () =>
      new Promise<void>((resolve) => {
        waiters.push(resolve);
        drain();
      }),
    onFailure(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
