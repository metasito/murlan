/**
 * The one place the dump filename shapes live. `backup-db.mjs` writes names
 * from `dumpName()`, `backup-encrypted.mjs` from `encryptedDumpName()`;
 * `prune-backups.mjs` parses both back with the regexes and `prunePlan()`.
 * A second copy of either is how a changed stamp format leaves the pruner
 * silently matching nothing — which is how encrypted dumps, sidecars and
 * all, used to accumulate forever.
 */
function dumpStamp(d) {
  return d.toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
}

export function dumpName(d) {
  return `murlan-${dumpStamp(d)}.sql`;
}

export function encryptedDumpName(d) {
  return `murlan-${dumpStamp(d)}.dump.enc`;
}

export const DUMP_NAME = /^murlan-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.sql$/;
export const ENCRYPTED_DUMP_NAME = /^murlan-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.dump\.enc$/;
/** The sidecars backup-encrypted.mjs writes beside each sealed dump. */
export const ENCRYPTED_SIDECARS = [".sha256", ".json"];

function stampMs(match) {
  const [, y, mo, d, h, mi, s] = match;
  return Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
}

/**
 * Which files in a backup directory are past retention, judged by the
 * filename's own stamp (a copied dump's mtime lies). Plain and encrypted
 * dumps are separate kinds with separate newest-kept guarantees: the newest
 * of each kind survives however old it is, so a paused schedule never
 * prunes its way to zero restorable dumps. An encrypted dump takes its
 * .sha256/.json sidecars with it, and a sidecar whose dump is already gone
 * is pruned once it is itself past retention — but never while its dump is
 * the kept newest. Anything the naming does not recognise is left alone.
 */
export function prunePlan(names, cutoffMs) {
  const present = new Set(names);
  const kinds = [
    { pattern: DUMP_NAME, sidecars: [] },
    { pattern: ENCRYPTED_DUMP_NAME, sidecars: ENCRYPTED_SIDECARS },
  ];
  const doomed = [];
  for (const { pattern, sidecars } of kinds) {
    const dumps = names
      .map((name) => ({ name, match: pattern.exec(name) }))
      .filter((entry) => entry.match)
      .sort((a, b) => a.name.localeCompare(b.name));
    const newest = dumps.at(-1)?.name;
    for (const { name, match } of dumps) {
      if (name === newest || stampMs(match) >= cutoffMs) continue;
      doomed.push(name, ...sidecars.map((suffix) => `${name}${suffix}`).filter((sidecar) => present.has(sidecar)));
    }
    // Orphan sidecars: the dump went (or never landed) and the sidecar is
    // past retention too. A sidecar of a surviving dump is not an orphan.
    for (const name of names) {
      for (const suffix of sidecars) {
        if (!name.endsWith(suffix)) continue;
        const dump = name.slice(0, -suffix.length);
        const match = pattern.exec(dump);
        if (match && !present.has(dump) && stampMs(match) < cutoffMs) doomed.push(name);
      }
    }
  }
  return [...new Set(doomed)].sort();
}
