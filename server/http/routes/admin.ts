import type { Express } from "express";
import { requireAdmin, requireOwner, signedInUser } from "../access.ts";
import { adminSnapshot } from "../admin.ts";
import { renderAdminDoor, renderAdminPage } from "../adminPage.ts";
import { ADMIN_ENTRY_LINK_TTL_MS, mintAuthToken, redeemAuthToken } from "../authTokens.ts";
import { runningCommitSha } from "../buildInfo.ts";
import { now } from "../clock.ts";
import { publicOrigin } from "../cors.ts";
import { sendMail } from "../mail.ts";
import { routeLimiter } from "../rateLimit.ts";
import { readParam } from "../validate.ts";
import { userStore } from "../../store/userStore.ts";
import { evictUser } from "../../socket/socketRegistry.ts";
import { friendships } from "../../socket/friendships.ts";
import { track } from "../../shared/inFlight.ts";
import { payload } from "../../shared/payload.ts";
import { logger } from "../../shared/logger.ts";
import { PROVISIONAL_ROUNDS } from "../../../lib/game/rating.ts";

/** How long one mailed link keeps /admin open to the session that followed it. */
const ADMIN_OPEN_MS = 12 * 60 * 60 * 1000;

export const adminLinkLimiter = routeLimiter({
  name: "admin-link",
  windowMs: 15 * 60 * 1000,
  defaultMax: 5,
  keyBy: "session",
  message: payload("RATE_LIMITED"),
});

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
  app.post("/admin/link", requireOwner, adminLinkLimiter, async (req, res) => {
    const { id, email, emailVerifiedAt } = signedInUser(res);
    if (!email || !emailVerifiedAt) {
      res.status(403).type("html").send(renderAdminDoor(false));
      return;
    }
    const token = await mintAuthToken(id, "admin_entry", ADMIN_ENTRY_LINK_TTL_MS);
    const link = `${publicOrigin() ?? `${req.protocol}://${req.get("host")}`}/admin/enter?token=${token}`;
    const sent = await sendMail(
      email,
      "Open the Murlan admin page",
      `Open this link in the browser you are signed in with. It works once, for ${ADMIN_ENTRY_LINK_TTL_MS / 60_000} minutes:\n\n${link}\n\n` +
        `If you did not ask for it, somebody is signed in to your account: change its password.`,
      id
    );
    res.status(sent ? 200 : 502).type("html").send(renderAdminDoor(true, sent ? "The link is on its way. Open it in this browser." : "The email could not be sent. Try again in a moment."));
  });

  app.get("/admin/enter", requireOwner, async (req, res) => {
    const token = typeof req.query.token === "string" ? req.query.token : "";
    const { id } = signedInUser(res);
    if (!(await redeemAuthToken(token, "admin_entry", id))) {
      res.status(403).type("html").send(renderAdminDoor(true, "That link has expired or was already used."));
      return;
    }
    req.session.adminUntil = now() + ADMIN_OPEN_MS;
    // Saved before the redirect goes out, which can arrive ahead of a save left to the response's end.
    await new Promise<void>((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));
    logger.info({ adminId: id }, "Admin page opened to a session");
    res.redirect(303, "/admin");
  });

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
