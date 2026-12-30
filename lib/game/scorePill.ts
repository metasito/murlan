// The score pill's standings (#1265): one row per seat, or per team in teams mode.
//
// Free of runtime `@/` imports, so `node --test` can load it — docs/agents/checks.md,
// "Node's TypeScript loader".
import { aggregateTeamScores } from "./gameEngine.ts";
import { standings } from "./standings.ts";
import { nameInitial } from "./initials.ts";
import { playerLabel } from "./playerLabel.ts";
import type { TranslationKey, TranslationParams } from "../../shared/i18n.ts";

type T = (key: TranslationKey, params?: TranslationParams) => string;

/** A row's name wherever the standings show it: a team by its label, a seat by `playerLabel`. */
export function pillRowName(row: Pick<PillRow, "name" | "mine">, teams: boolean, t: T): string {
  return teams ? t("lobby.team", { team: row.name }) : playerLabel(row.mine, row.name, t);
}

/** What the standings race to: the target, or the single round's format, which has none. */
export function pillRace(score: { target: number; single?: boolean }, t: T): string {
  return score.single ? t("result.singleRoundFormat") : t("scorePill.race", { target: score.target });
}

export interface PillRow {
  /** Engine player id, or the team letter in teams mode. */
  key: string;
  name: string;
  initial: string;
  total: number;
  gain: number;
  /** Shared by rows level on points. */
  place: number;
  mine: boolean;
  /** The total before the round just played. */
  before: number;
  beforePlace: number;
  /** The row's index in the standings before the round, a tie kept in today's order. */
  beforePos: number;
  /** When its gain counts in: its place in the round's finishing order. */
  order: number;
}

export interface PillStandings {
  teams: boolean;
  rows: PillRow[];
  mine: { total: number; place: number } | null;
}

export function scorePillStandings({
  players,
  teams,
  scores,
  placementPoints,
  finishingOrder,
  viewerId,
  winners = [],
}: {
  players: readonly { id: string; name: string; team?: string }[];
  teams: boolean;
  scores: Record<string, number>;
  placementPoints: Record<string, number>;
  finishingOrder: readonly string[];
  viewerId: string | undefined;
  /** Who won, once the match is over: placed ahead of level or higher points, which a match somebody left can end on. */
  winners?: readonly string[];
}): PillStandings {
  const finishedAt = (id: string) => {
    const at = finishingOrder.indexOf(id);
    return at === -1 ? finishingOrder.length : at;
  };
  const viewerTeam = players.find((p) => p.id === viewerId)?.team;

  let entries: (Omit<PillRow, "place" | "before" | "beforePlace" | "beforePos" | "order"> & { finishedAt: number })[];
  if (teams) {
    const teamOf = Object.fromEntries(players.map((p) => [p.id, p.team ?? ""]));
    const totals = aggregateTeamScores(scores, teamOf);
    const gains = aggregateTeamScores(placementPoints, teamOf);
    entries = Object.keys(totals).map((team) => ({
      key: team,
      name: team,
      initial: team,
      total: totals[team],
      gain: gains[team] ?? 0,
      mine: team === viewerTeam,
      finishedAt: Math.min(...players.filter((p) => p.team === team).map((p) => finishedAt(p.id))),
    }));
  } else {
    entries = players.map((p) => ({
      key: p.id,
      name: p.name,
      initial: nameInitial(p.name),
      total: scores[p.id] ?? 0,
      gain: placementPoints[p.id] ?? 0,
      mine: p.id === viewerId,
      finishedAt: finishedAt(p.id),
    }));
  }

  const winning = new Set(winners.map((id) => (teams ? players.find((p) => p.id === id)?.team : id)));
  const ranked = standings(entries.map((e) => ({ ...e, points: e.gain, before: e.total - e.gain }))).sort(
    (a, b) => Number(winning.has(b.key)) - Number(winning.has(a.key))
  );
  const beforeOrder = ranked.map((_, i) => i).sort((a, b) => ranked[b].before - ranked[a].before || a - b);
  const finishOrder = ranked.map((_, i) => i).sort((a, b) => ranked[a].finishedAt - ranked[b].finishedAt || a - b);
  const rows = ranked.map(
    ({ finishedAt: _f, points: _p, ...row }, i, all): PillRow => ({
      ...row,
      place: winning.has(row.key) ? 1 : 1 + all.filter((other) => winning.has(other.key) || other.total > row.total).length,
      beforePlace: 1 + all.filter((other) => other.before > row.before).length,
      beforePos: beforeOrder.indexOf(i),
      order: finishOrder.indexOf(i),
    })
  );
  const mine = rows.find((r) => r.mine);
  return { teams, rows, mine: mine ? { total: mine.total, place: mine.place } : null };
}

/** `delta` is undefined where only the last round's change is known, which is not the match's. */
export type MatchRating = { delta: number | undefined; rating?: number; provisionalLeft?: number } | { notRecorded: true } | { notRanked: true };

/** What the pill shows once it becomes the match's board; the actions and the rating pass through untouched. */
export interface MatchBoard<Actions, Rating> {
  winnerKeys: string[];
  actions: Actions;
  winner: { name: string; mine: boolean; draw: boolean; total?: number; rating?: Rating; finish?: { place: number; of: number } };
}

export function matchBoardFor<Actions, Rating>(i: {
  standings: PillStandings;
  players: readonly { id: string; team?: string }[];
  winners: readonly string[];
  actions: Actions;
  rating?: Rating;
  t: T;
}): MatchBoard<Actions, Rating> {
  const { standings: pill, t } = i;
  const teamOf: Record<string, string | undefined> = Object.fromEntries(i.players.map((p) => [p.id, p.team]));
  const winnerKeys = i.winners.map((id) => (pill.teams ? (teamOf[id] ?? id) : id));
  const won = pill.rows.filter((row) => winnerKeys.includes(row.key));
  const lostAt = won.length > 0 && !won.some((row) => row.mine) ? pill.mine?.place : undefined;
  return {
    winnerKeys,
    actions: i.actions,
    winner: {
      name: won.map((row) => pillRowName(row, pill.teams, t)).join(" · "),
      mine: won.length === 1 && won[0].mine,
      draw: won.length > 1,
      total: won.length === 1 ? won[0].total : undefined,
      rating: i.rating,
      finish: lostAt === undefined ? undefined : { place: lostAt, of: pill.rows.length },
    },
  };
}
