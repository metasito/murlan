// The fans' gloss memo's comparator. JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

/** Plain data told apart by value: numbers, strings, arrays and objects of them, field by field. */
function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((k) => k in right && sameData(left[k], right[k]));
}

/** The fan lays its places out afresh on every render, so equal places are told by value: a bot's move that leaves this fan alone then redraws none of its gloss. The store and the callback are told by identity. */
export function sameGloss<P extends { tracks: object; onCover: unknown }>(a: P, b: P): boolean {
  return a.tracks === b.tracks && a.onCover === b.onCover && sameData({ ...a, tracks: 0, onCover: 0 }, { ...b, tracks: 0, onCover: 0 });
}
