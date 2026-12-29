import { useMemo } from "react";
import { useQuery, type QueryClient, type UseQueryOptions, type UseQueryResult } from "@tanstack/react-query";
import type { ParamsOf, QueryOf, ResOf } from "@/shared/http";
import { api, apiPath, REQUEST_TIMEOUT_MS, type Call, type RouteOf as RouteOfCall } from "./query-client";

/** A cacheable read: a GET in the contract, named by its path under /api, that takes no query string. */
export type Read = Call extends infer C
  ? C extends `GET ${infer P}`
    ? QueryOf<RouteOfCall<C & Call>> extends undefined
      ? P
      : never
    : never
  : never;

type RouteOf<P extends Read> = RouteOfCall<`GET ${P}`>;
type Params<P extends Read> = keyof ParamsOf<RouteOf<P>> extends never ? [] : [params: ParamsOf<RouteOf<P>>];
export type Answer<P extends Read> = ResOf<RouteOf<P>>;
/** A read whose answer is a list of rows with ids, which a pushed row can be seated in. */
export type ListRead = { [P in Read]: Answer<P> extends readonly { id: string }[] ? P : never }[Read];
export type Row<P extends ListRead> = Answer<P>[number];

declare const read: unique symbol;
/** One cache entry: the URL it is read from, and at the type level which read answers it. */
export type ApiKey<P extends Read = Read> = readonly [url: string] & { readonly [read]: P };

export function queryKey<P extends Read>(path: P, ...[params]: Params<P>): ApiKey<P> {
  return [apiPath(path, params as Record<string, string> | undefined)] as unknown as ApiKey<P>;
}

export function useApi<P extends Read>(
  key: ApiKey<P>,
  options: Omit<UseQueryOptions<Answer<P>>, "queryKey" | "queryFn"> = {}
): UseQueryResult<Answer<P>> {
  return useQuery<Answer<P>>({ ...options, queryKey: key, queryFn: () => api(key) });
}

/**
 * The accounts the viewer has blocked, asked for afresh wherever it is read; undefined until the server has said,
 * and asked again until it does.
 */
export function useBlockedIds(): ReadonlySet<string> | undefined {
  const { data } = useApi(queryKey("blocks"), { refetchOnMount: "always", retry: true });
  return useMemo(() => data && new Set(data.map((player) => player.id)), [data]);
}

/**
 * Writes a block the server has just taken into the list, where one is held, so it holds before the list is read again.
 * A read still out may have been answered before the block, and must not be what is kept.
 */
export async function markBlocked(qc: QueryClient, { id, username }: Row<"blocks">): Promise<void> {
  await qc.cancelQueries({ queryKey: queryKey("blocks") });
  qc.setQueryData<Row<"blocks">[]>(queryKey("blocks"), (rows) => rows && [{ id, username }, ...rows.filter((row) => row.id !== id)]);
}

export const ladderBoards = {
  global: queryKey("ratings/leaderboard"),
  friends: queryKey("ratings/leaderboard/friends"),
} as const;
const ladder = Object.values(ladderBoards);
const friendLists = [queryKey("friends"), queryKey("friends/requests"), queryKey("friends/sent")];

/** What each event can have moved, the server being the one who knows by how much. */
export const stale = {
  afterRound: [
    queryKey("stats/me"),
    queryKey("stats/history"),
    queryKey("stats/achievements"),
    queryKey("ratings/me"),
    ...ladder,
  ],
  /** The ladder is the only cached list that carries the viewer's own name. */
  afterRename: ladder,
  /** A push to a socket that was down reaches nobody and is never retried. */
  onReconnect: [...friendLists, queryKey("friends/invites")],
  friendAccepted: friendLists,
  /** A block ends the friendship, its pending requests and its invites. */
  afterBlock: [...friendLists, queryKey("friends/invites"), queryKey("blocks"), ladderBoards.friends],
} as const satisfies Record<string, readonly ApiKey[]>;

/**
 * Those of `keys` whose answer may be from before a change made `ageMs` ago. An answer is stamped when it lands and may
 * have been read a whole request earlier; one still on its way counts from now.
 */
export function readBefore(qc: QueryClient, keys: readonly ApiKey[], ageMs: number): readonly ApiKey[] {
  return keys.filter((queryKey) => {
    const state = qc.getQueryState(queryKey);
    if (!state) return false;
    const heldMs = state.dataUpdatedAt ? Date.now() - state.dataUpdatedAt : 0;
    return state.status === "error" || heldMs < 0 || ageMs <= heldMs + REQUEST_TIMEOUT_MS;
  });
}

export function markStale(qc: QueryClient, keys: readonly ApiKey[]): void {
  for (const queryKey of keys) void qc.invalidateQueries({ queryKey });
}
