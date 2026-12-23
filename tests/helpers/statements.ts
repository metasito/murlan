import type { TestContext } from "node:test";
import pg from "pg";

export type Statement = { client: pg.Client; text: string; values: unknown[] };

/** Every statement `pg` sends from here on, until `t.mock.restoreAll()`. */
export function recordStatements(t: TestContext): Statement[] {
  const seen: Statement[] = [];
  const original = pg.Client.prototype.query as (...args: unknown[]) => unknown;
  t.mock.method(pg.Client.prototype, "query", function (this: pg.Client, ...args: unknown[]) {
    const [q, v] = args as [string | { text?: string; values?: unknown[] }, unknown];
    const text = typeof q === "string" ? q : (q?.text ?? "");
    seen.push({ client: this, text, values: Array.isArray(v) ? v : typeof q === "string" ? [] : (q?.values ?? []) });
    return original.apply(this, args);
  });
  return seen;
}

/** Every node of an `EXPLAIN (FORMAT JSON)` answer that names an index. */
export function indexNodes(plan: unknown): Record<string, unknown>[] {
  if (Array.isArray(plan)) return plan.flatMap(indexNodes);
  if (!plan || typeof plan !== "object") return [];
  const node = plan as Record<string, unknown>;
  return [...(typeof node["Index Name"] === "string" ? [node] : []), ...Object.values(node).flatMap(indexNodes)];
}
