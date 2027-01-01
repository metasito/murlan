// The /admin page, rendered here and served as HTML.
//
// Deliberately outside the design system: it is not player-facing, it has one
// reader, and none of its words go through `t()`. It is also never part of the
// app bundle — shipping admin code to every player's browser was rejected on
// #103 — which is the reason this renders a string rather than being a screen.
import type { AdminSnapshot } from "./admin.ts";
import { WINDOW_DAYS } from "./admin.ts";
import { CLIENT_ERROR_RETENTION_DAYS, ERROR_GROUP_WINDOW_DAYS } from "./clientErrors.ts";
import { BUG_REPORT_RETENTION_DAYS } from "./bugReports.ts";
import { PLAYER_REPORT_RETENTION_DAYS } from "../store/playerReports.ts";
import { ERROR_GROUP_RETENTION_DAYS } from "./serverErrors.ts";
import { USAGE_RETENTION_DAYS } from "../shared/usage.ts";
import type { UsageName } from "../../shared/usage.ts";
import { escapeHtml } from "./escapeHtml.ts";

/** `html` is markup written here, with every value in it already escaped. */
type Cell = string | number | { html: string };

function table(headers: string[], rows: Cell[][]): string {
  if (rows.length === 0) return `<p class="empty">No rows yet.</p>`;
  const head = headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("");
  const body = rows
    .map((row) => `<tr>${row.map((cell) => `<td>${typeof cell === "object" ? cell.html : escapeHtml(cell)}</td>`).join("")}</tr>`)
    .join("");
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function button(userId: string, action: "suspend" | "restore" | "reset-name", label: string): string {
  return `<form method="post" action="/admin/users/${escapeHtml(userId)}/${action}"><button>${label}</button></form>`;
}

/** The name it was filed against, and what has become of the account since. */
function reportedCell({ reported, reportedUsername }: AdminSnapshot["playerReports"][number]): string {
  const since = [
    !reported && "account deleted",
    reported && reported.username !== reportedUsername && `now ${reported.username}`,
    reported?.suspendedAt && "suspended",
  ].filter(Boolean);
  return since.length === 0 ? reportedUsername : `${reportedUsername} (${since.join(", ")})`;
}

function reportActions({ reported }: AdminSnapshot["playerReports"][number]): string {
  if (!reported) return "";
  const standing = reported.suspendedAt
    ? button(reported.id, "restore", "Restore")
    : reported.isAdmin ? "" : button(reported.id, "suspend", "Suspend");
  return standing + button(reported.id, "reset-name", "Reset name");
}

function panel(question: string, content: string): string {
  return `<section><h2>${escapeHtml(question)}</h2>${content}</section>`;
}

function ago(from: string, to: string): string {
  const minutes = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60_000));
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1_440)} days ago`;
}

function serverErrorsPanel({ serverErrors, generatedAt }: AdminSnapshot): string {
  return panel(
    "Server errors",
    `<div class="worded">` + table(
      ["Problem", "Cause", "Where", "Who", "On its latest day", "In all", "Last seen", "First seen"],
      serverErrors.map((g) => [g.message, g.cause, g.location, g.players.join(", "), g.dayCount, g.count, ago(g.lastSeen, generatedAt), ago(g.firstSeen, generatedAt)])
    ) + `</div>` +
      serverErrors
        .map((g) => `<details><summary>${escapeHtml(g.message)}</summary><pre>${escapeHtml(g.sample)}</pre></details>`)
        .join("") +
      `<p class="meta">One row per cause. What happened within the last hour comes first, then the ` +
      `latest day's most frequent. Open a line above for its latest example. A crash that stopped the ` +
      `server at once is only in the server log. Kept ${ERROR_GROUP_RETENTION_DAYS} days after an ` +
      `error was last seen.</p>`
  );
}

/** The steps every session passes in this order, so a fall between two is people lost. */
const FUNNEL = [
  ["app.opened", "Opened the app signed in"],
  ["room.joined", "Took a seat"],
  ["game.firstMoveMade", "Match began"],
] as const satisfies [UsageName, string][];

const MAIL_FAILURES = [
  ["mail.sendFailed.unconfigured", "Not configured"],
  ["mail.sendFailed.recipient", "Player's address refused"],
  ["mail.sendFailed.rejected", "Rejected by provider"],
  ["mail.sendFailed.network_error", "Could not connect"],
] as const satisfies [UsageName, string][];

const share = (part: number, whole: number) => (whole === 0 ? "—" : `${Math.round((100 * part) / whole)}%`);
const lost = (from: number, to: number) => share(Math.max(0, from - to), from);

type Totals = (name: UsageName) => { count: number; players: number };

/** What `rows` add up to, per step. */
function totalsOf(rows: AdminSnapshot["usage"]): Totals {
  return (name) =>
    rows
      .filter((row) => row.name === name)
      .reduce((sum, row) => ({ count: sum.count + row.count, players: sum.players + row.players }), { count: 0, players: 0 });
}

/** One entry per day that has rows, newest first. */
function usageDays(usage: AdminSnapshot["usage"]): [string, Totals][] {
  return [...Map.groupBy(usage, (row) => row.day)].map(([day, rows]) => [day, totalsOf(rows)]);
}

function funnelPanel({ usage }: AdminSnapshot): string {
  const all = totalsOf(usage);
  const played = (of: Totals) => of("game.firstMoveMade").players;
  const losses = (of: Totals) => FUNNEL.slice(1).map(([name], i) => lost(of(FUNNEL[i]![0]).players, of(name).players));
  const lossesOverall = ["", ...losses(all)];
  return panel(
    "Where people drop out",
    table(
      [`Step, last ${WINDOW_DAYS} days`, "Players", "Times", "Lost since the step above"],
      FUNNEL.map(([name, label], i) => [label, all(name).players, all(name).count, lossesOverall[i]!])
    ) +
      `<p>${all("game.abandoned").players} left a round they were still playing ` +
      `(${share(all("game.abandoned").players, played(all))} of those whose match began). ` +
      `${all("tutorial.started").players} started the tutorial for the first time.</p>` +
      table(
        ["Day", "Tutorial", "Lobby", "Seat", "Lost", "Match began", "Lost", "Left mid-round", "Share"],
        usageDays(usage).map(([day, of]) => {
          const [noSeat, noMatch] = losses(of);
          return [
            day, of("tutorial.started").players, of("app.opened").players,
            of("room.joined").players, noSeat!, played(of), noMatch!,
            of("game.abandoned").players, share(of("game.abandoned").players, played(of)),
          ];
        })
      ) +
      `<p class="meta">Players are counted once a day per step (UTC), so the ${WINDOW_DAYS}-day figures add up ` +
      `days: someone here on ten days counts ten times. A server restart, or moving to another server, ` +
      `counts a player again that day. Kept ${USAGE_RETENTION_DAYS} days.</p>`
  );
}

function mailPanel({ mail, usage }: AdminSnapshot): string {
  const counts = (of: Totals) => MAIL_FAILURES.map(([name]) => of(name).count);
  return panel(
    "Mail health",
    table(
      ["Configured", "Attempted", "Succeeded", "Failed"],
      [[mail.configured ? "yes" : "no", mail.attempted, mail.succeeded, mail.failed]]
    ) +
      `<p class="meta">Since this process last started. "no" means verification and ` +
      `password-reset mail is silently a no-op.</p>` +
      table(
        ["Failed sends", ...MAIL_FAILURES.map(([, label]) => label)],
        [
          [`Last ${WINDOW_DAYS} days`, ...counts(totalsOf(usage))],
          ...usageDays(usage).map(([day, of]) => [day, ...counts(of)]).filter(([, ...n]) => n.some((c) => c !== 0)),
        ]
      )
  );
}

/** Dense and legible, and nothing more — no fonts, no colours, no framework. */
const CSS = `
  body { font: 13px/1.45 ui-monospace, Menlo, Consolas, monospace; margin: 2rem; max-width: 60rem; }
  h1 { font-size: 1.2rem; }
  h2 { font-size: 1rem; margin: 1.6rem 0 .4rem; }
  table { border-collapse: collapse; }
  th, td { border: 1px solid #999; padding: .15rem .5rem; text-align: right; }
  th:first-child, td:first-child { text-align: left; }
  .worded :is(th, td):nth-child(-n+3) { text-align: left; }
  form { display: inline; }
  .empty { color: #666; }
  .meta { color: #666; }
`;

const page = (body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Murlan admin</title><style>${CSS}</style></head>
<body>
<h1>Murlan</h1>
${body}
</body></html>`;

/** The second step of signing in: what an administrator is shown until a mailed link has confirmed the session. */
export function renderAdminDoor(hasMailbox: boolean, said?: string): string {
  if (!hasMailbox) return page(`<p>This account has no verified email address, and the link that opens this page is only sent to one. The runbook says how to give it one.</p>`);
  return page(`<p>${said ?? "One more step: open the link sent to your verified address, in this browser."}</p>
<form method="post" action="/admin/link"><button>Send the link</button></form>`);
}

export function renderAdminPage(snapshot: AdminSnapshot): string {
  const panels = [
    serverErrorsPanel(snapshot),
    funnelPanel(snapshot),
    panel(
      "Signups over time",
      table(["Day", "Signups"], snapshot.signups.map((s) => [s.day, s.n]))
    ),
    panel(
      "Played today / this week",
      table(
        ["Window", "Distinct players"],
        [
          ["Today", snapshot.activeToday],
          ["This week", snapshot.activeThisWeek],
          ["Registered, all time", snapshot.totalUsers],
        ]
      )
    ),
    panel(
      "Retention cohorts",
      table(
        ["Week joined", "Joined", "Ever played"],
        snapshot.retention.map((r) => [r.cohort, r.joined, r.played])
      )
    ),
    panel(
      "Around but not playing",
      `<p>${snapshot.aroundNotPlaying} seen in the last 7 days with no finished match in that time.</p>`
    ),
    panel(
      "Ladder health",
      table(["Rating", "Players"], snapshot.ratings.map((r) => [r.bucket, r.n])) +
        `<p class="meta">${snapshot.provisionalPlayers} still provisional.</p>`
    ),
    panel(
      "Match balance",
      table(
        ["Players", "Matches", "Avg points"],
        snapshot.matchBalance.map((m) => [m.playerCount, m.matches, m.averagePoints])
      ) +
        table(["Placement", "Times"], snapshot.placements.map((p) => [p.placement, p.n]))
    ),
    panel(
      "Started but never finished",
      table(["Room status", "Rooms"], snapshot.unfinished.map((u) => [u.status, u.n])) +
        `<p>${snapshot.staleGames} game(s) saved but untouched for over a day.</p>`
    ),
    panel(
      "Client crashes",
      `<p>${snapshot.crashesThisWeek} reported in the last 7 days.</p>` +
        table(
          ["Crash", "Count", "Last seen", "Location"],
          snapshot.crashGroups.map((g) => [g.message, g.count, g.lastSeen, g.location])
        ) +
        `<p class="meta">One row per distinct crash. Count and last-seen are ` +
        `over the last ${ERROR_GROUP_WINDOW_DAYS} days; reports are kept ` +
        `${CLIENT_ERROR_RETENTION_DAYS} days.</p>`
    ),
    mailPanel(snapshot),
    panel(
      "Bug reports",
      table(
        ["When", "Who", "What they said", "Where", "Build"],
        snapshot.bugReports.map((r) => [r.at, r.who, r.description, r.where, r.build])
      ) +
        `<p class="meta">A player's own words, newest first, kept for ` +
        `${BUG_REPORT_RETENTION_DAYS} days. No game state is collected.</p>`
    ),
    panel(
      "Player reports",
      table(
        ["When", "Reporter", "Reported", "Reason", "Their words", "Act"],
        snapshot.playerReports.map((r) => [
          r.createdAt.toISOString(), r.reporter, reportedCell(r), r.reason, r.details ?? "", { html: reportActions(r) },
        ])
      ) +
        `<p class="meta">One player reporting another, newest first, kept for ` +
        `${PLAYER_REPORT_RETENTION_DAYS} days. The reported name is as it read when the report was ` +
        `made. Suspend signs the account out everywhere, gives its seat to a bot and refuses every ` +
        `sign-in until Restore. Reset name gives it a generated one.</p>`
    ),
    panel(
      "Suspended accounts",
      table(
        ["Name", "Since", "Act"],
        snapshot.suspended.map((a) => [a.username, a.suspendedAt!.toISOString(), { html: button(a.id, "restore", "Restore") }])
      )
    ),
  ].join("");

  return page(`<p class="meta">Generated ${escapeHtml(snapshot.generatedAt)} · counts over the last ${WINDOW_DAYS} days unless stated.</p>
${panels}`);
}
