type Equal<T> = (a: T, b: T) => boolean;

/** Two cards are the same card by id: every `game:state` rebuilds every card object. */
export const byId: Equal<{ id: string }> = (a, b) => a.id === b.id;

/** The same keys holding the same values, one level down. */
export function shallowEqual<T extends object | null | undefined>(a: T, b: T): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every(
    (k) => Object.prototype.hasOwnProperty.call(b, k) && (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]
  );
}

const isPlain = (v: object) => Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype;

/** The same plain data all the way down; anything else, a shared value's own object included, is itself or nothing. */
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (!isPlain(a) || !isPlain(b) || Array.isArray(a) !== Array.isArray(b) || "_isReanimatedSharedValue" in a) return false;
  const ka = Object.keys(a);
  return (
    ka.length === Object.keys(b).length &&
    ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && sameData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
}

/**
 * A `React.memo` comparator over the union of both sides' props, each compared by `Object.is` except
 * the ones named, which take their own test or are `"ignore"`d. A prop nobody names is compared, so
 * adding one cannot make the component ignore it.
 */
export function propsEqualExcept<P extends object>(by: { [K in keyof P]?: Equal<P[K]> | "ignore" }): Equal<P> {
  return (a, b) => {
    const pa = a as Record<string, unknown>;
    const pb = b as Record<string, unknown>;
    const tests = by as Record<string, Equal<unknown> | "ignore" | undefined>;
    const keys = new Set([...Object.keys(pa), ...Object.keys(pb)]);
    for (const k of keys) {
      const test = tests[k];
      if (test === "ignore") continue;
      if (test ? !test(pa[k], pb[k]) : !Object.is(pa[k], pb[k])) return false;
    }
    return true;
  };
}
