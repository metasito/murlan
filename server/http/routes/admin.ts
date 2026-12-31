import type { Express } from "express";
import { requireAdmin } from "../access.ts";
import { adminSnapshot } from "../admin.ts";
import { renderAdminPage } from "../adminPage.ts";
import { runningCommitSha } from "../buildInfo.ts";
import { routeLimiter } from "../rateLimit.ts";
import { readParam } from "../validate.ts";
import { userStore } from "../../store/userStore.ts";
import { evictUser } from "../../socket/socketRegistry.ts";
import { friendships } from "../../socket/friendships.ts";
import { track } from "../../shared/inFlight.ts";
import { payload } from "../../shared/payload.ts";
import { logger } from "../../shared/logger.ts";
import { PROVISIONAL_ROUNDS } from "../../../lib/game/rating.ts";

/** After `requireAdmin` on each route, so nobody else is answered anything but its 404. */
export const adminLimiter = routeLimiter({
  name: "admin",
  windowMs: 60 * 1000,
  defaultMax: 60,
  keyBy: "session",
  message: payload("RATE_LIMITED"),
});

// Server-rendered on purpose. This is never part of the app bundle, so no
// admin code reaches a player's browser (#103). Plain `app.get`, never the
// contract: shared/http.ts reaches the client's types, and /admin is not to be
// named there.
export function mountAdmin(app: Express): void {
  app.get("/admin", requireAdmin, async (_req, res) => {
    try {
      const snapshot = await adminSnapshot(PROVISIONAL_ROUNDS);
      res.type("html").send(renderAdminPage(snapshot));
    } catch (err) {
      logger.error({ err }, "Failed to build the admin snapshot");
      res.status(500).type("text/plain").send("Snapshot failed");
    }
  });

  app.post("/admin/users/:userId/suspend", requireAdmin, adminLimiter, async (req, res) => {
    const userId = readParam(res, req.params.userId);
    if (userId === null) return;
    const seatedRoomIds = await userStore.suspend(userId);
    if (!seatedRoomIds) {
      res.status(409).type("text/plain").send("Not suspended: no such account, or an administrator's");
      return;
    }
    await evictUser(userId, seatedRoomIds);
    logger.info({ adminId: req.session.userId, userId }, "Account suspended");
    res.redirect(303, "/admin");
  });

  app.post("/admin/users/:userId/restore", requireAdmin, adminLimiter, async (req, res) => {
    const userId = readParam(res, req.params.userId);
    if (userId === null) return;
    await userStore.restore(userId);
    logger.info({ adminId: req.session.userId, userId }, "Account restored");
    res.redirect(303, "/admin");
  });

  app.post("/admin/users/:userId/reset-name", requireAdmin, adminLimiter, async (req, res) => {
    const userId = readParam(res, req.params.userId);
    if (userId === null) return;
    await userStore.resetUsername(userId);
    void track(friendships.shownTo(userId).then(friendships.changedFor));
    logger.info({ adminId: req.session.userId, userId }, "Username reset");
    res.redirect(303, "/admin");
  });

  app.get("/api/admin/version", requireAdmin, (_req, res) => {
    res.json({ env: process.env.NODE_ENV, commit: runningCommitSha() });
  });
}
