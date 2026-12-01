/**
 * A ban with a list of offenders still to be ported. `counts` is what a scan found per file;
 * `allowed` are files the ban exempts; `pending` are files still offending, with their exact count.
 * The list can only shrink: a new offender, a changed count, a pending file that no longer offends
 * and an allowed file that no longer holds the thing are each a problem.
 */
export function pendingProblems(
  counts: Record<string, number>,
  allowed: readonly string[],
  pending: Readonly<Record<string, number>>
): string[] {
  const problems: string[] = [];
  for (const [file, n] of Object.entries(counts)) {
    if (allowed.includes(file)) continue;
    if (!(file in pending)) problems.push(`${file}: ${n} new, not allowed and not pending`);
    else if (pending[file] !== n) problems.push(`${file}: pending says ${pending[file]}, found ${n}`);
  }
  for (const file of Object.keys(pending)) {
    if (!counts[file]) problems.push(`${file}: stale pending entry, it no longer offends; delete it`);
  }
  for (const file of allowed) {
    if (!counts[file]) problems.push(`${file}: allowed but holds none, so the allow-list is stale`);
  }
  return problems;
}
