/**
 * A ban with a list of offenders still to be ported. `counts` is what a scan found per file;
 * `allowed` are files the ban exempts, with the exact number of hits each may hold; `pending` are
 * files still offending, with their exact count. The pending list can only shrink: a new offender,
 * a changed count, a pending file that no longer offends and an allowance that no longer matches
 * are each a problem.
 */
export function pendingProblems(
  counts: Record<string, number>,
  allowed: Readonly<Record<string, number>>,
  pending: Readonly<Record<string, number>>
): string[] {
  const problems: string[] = [];
  for (const [file, n] of Object.entries(counts)) {
    if (file in allowed) continue;
    if (!(file in pending)) problems.push(`${file}: ${n} new, not allowed and not pending`);
    else if (pending[file] !== n) problems.push(`${file}: pending says ${pending[file]}, found ${n}`);
  }
  for (const file of Object.keys(pending)) {
    if (!counts[file]) problems.push(`${file}: stale pending entry, it no longer offends; delete it`);
  }
  for (const [file, n] of Object.entries(allowed)) {
    if ((counts[file] ?? 0) !== n) problems.push(`${file}: allowed ${n}, found ${counts[file] ?? 0}`);
  }
  return problems;
}
