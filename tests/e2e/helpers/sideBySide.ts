/**
 * Branches run at once, and every one is waited for: `Promise.all` rejects on
 * the first failure and leaves the rest driving pages against the same server
 * while the next test runs, their own failures swallowed. Here a failure is
 * slower, not quieter — all of them are named in the one throw, each with the
 * causes it wraps, and all of them are kept as that throw's cause.
 */
export async function sideBySide<T>(branches: readonly (() => Promise<T>)[]): Promise<T[]> {
  if (branches.length === 0) throw new Error("sideBySide: no branches to run");
  const settled = await Promise.allSettled(branches.map(async (branch) => branch()));
  const failures = settled.flatMap((outcome) => (outcome.status === "rejected" ? [outcome.reason] : []));
  if (failures.length > 0) {
    const said = failures.map(named);
    throw new Error(`${failures.length} of ${branches.length} branches failed: ${said.join("; ")}`, {
      cause: failures.length === 1 ? failures[0] : new AggregateError(failures, `${failures.length} branch failures`),
    });
  }
  return settled.map((outcome) => (outcome as PromiseFulfilledResult<T>).value);
}

/** A failure and what it wraps, flattened into the one line that names it. */
function named(failure: unknown): string {
  if (!(failure instanceof Error)) return String(failure);
  const causes: string[] = [];
  const seen = new Set<unknown>([failure]);
  // An aggregate's own message already names what it holds, so the walk stops
  // there rather than saying every one of them a second time.
  for (let cause = failure.cause; cause !== undefined && !seen.has(cause); cause = cause instanceof Error ? cause.cause : undefined) {
    seen.add(cause);
    causes.push(cause instanceof Error ? cause.message : String(cause));
    if (cause instanceof AggregateError) break;
  }
  return causes.length === 0 ? failure.message : `${failure.message} (caused by: ${causes.join("; caused by: ")})`;
}
