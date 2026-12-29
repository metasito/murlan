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
  mail: { configured: true, attempted: 0, succeeded: 0, failed: 0 },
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
