import { test } from "node:test";
import assert from "node:assert/strict";
import { renderAdminPage } from "../../server/http/adminPage.ts";
import type { AdminSnapshot } from "../../server/http/admin.ts";
import { ERROR_GROUP_WINDOW_DAYS } from "../../server/http/clientErrors.ts";

const snapshot: AdminSnapshot = {
  generatedAt: new Date(0).toISOString(),
  signups: [],
  totalUsers: 0,
  activeToday: 0,
  activeThisWeek: 0,
  retention: [],
  aroundNotPlaying: 0,
  ratings: [],
  provisionalPlayers: 0,
  matchBalance: [],
  placements: [],
  unfinished: [],
  staleGames: 0,
  crashesThisWeek: 0,
  crashGroups: [],
  bugReports: [],
  playerReports: [],
  suspended: [],
  mail: { configured: true, attempted: 0, succeeded: 0, failed: 0 },
  usage: [],
  serverErrors: [],
};

function panelText(html: string, title: string): string {
  const at = html.indexOf(title);
  assert.ok(at >= 0, `no "${title}" panel`);
  const next = html.indexOf("<h2", at);
  return html.slice(at, next < 0 ? undefined : next);
}

test("the crash panel states the window its groups are counted over", () => {
  const text = panelText(renderAdminPage(snapshot), "Client crashes");
  assert.match(text, new RegExp(`Count and last-seen are over the last ${ERROR_GROUP_WINDOW_DAYS} days`));
  assert.doesNotMatch(text, /Count and last-seen are over the 90-day/);
});

test("the funnel states what is lost between steps, over the window and per day, and mail by reason", () => {
  const day = (d: string, lobby: number, seat: number, began: number) => [
    { day: d, name: "app.opened" as const, count: lobby * 3, players: lobby },
    { day: d, name: "room.joined" as const, count: seat, players: seat },
    { day: d, name: "game.firstMoveMade" as const, count: began, players: began },
  ];
  const html = renderAdminPage({
    ...snapshot,
    usage: [
      ...day("2026-12-29", 10, 5, 4),
      { day: "2026-12-29", name: "game.abandoned", count: 1, players: 1 },
      { day: "2026-12-29", name: "mail.sendFailed.rejected", count: 7, players: 2 },
      ...day("2026-12-28", 30, 25, 26),
    ],
  });
  const funnel = panelText(html, "Where people drop out");
  assert.ok(funnel.includes("<td>Opened the app signed in</td><td>40</td><td>120</td><td></td>"), funnel);
  assert.ok(funnel.includes("<td>Took a seat</td><td>30</td><td>30</td><td>25%</td>"), funnel);
  assert.ok(funnel.includes("<td>Match began</td><td>30</td><td>30</td><td>0%</td>"), funnel);
  assert.ok(funnel.includes("<td>2026-12-29</td><td>0</td><td>10</td><td>5</td><td>50%</td><td>4</td><td>20%</td><td>1</td><td>25%</td>"), funnel);
  assert.match(panelText(html, "Mail health"), /<td>2026-12-29<\/td><td>0<\/td><td>0<\/td><td>7<\/td><td>0<\/td>/);
});

test("a server error's text reaches the page escaped, in its row and in its example", () => {
  const hostile = "<img src=x>";
  const at = snapshot.generatedAt;
  const group = { players: [hostile], message: hostile, cause: hostile, location: hostile, sample: hostile, count: 9, dayCount: 4, firstSeen: at, lastSeen: at };
  const text = panelText(renderAdminPage({ ...snapshot, serverErrors: [group] }), "Server errors");
  assert.ok(!text.includes(hostile));
  assert.match(text, /<td>4<\/td><td>9<\/td><td>0 min ago<\/td>/);
});
