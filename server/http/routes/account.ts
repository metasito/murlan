import type { Express } from "express";
import { AccountExportDownloadQuery, FigureSchema, FriendsMayWatchSchema, PushTokenSchema, RenameSchema, WebPushSubscriptionSchema } from "../../../shared/httpSchemas.ts";
import { accountExportName } from "../../../shared/accountExportName.ts";
import { DEFAULT_LOCALE } from "../../../shared/i18n.ts";
import { routeLimiter } from "../rateLimit.ts";
import { readLimiter } from "./readLimiter.ts";
import { on, onSignedIn } from "../mount.ts";
import { validate, validateQuery } from "../validate.ts";
import { ACCOUNT_EXPORT_LINK_TTL_MS, mintAuthToken, redeemAuthToken } from "../authTokens.ts";
import { sessionUser } from "../accountSession.ts";
import { deleteUser } from "../deleteAccount.ts";
import { exportAccount } from "../exportAccount.ts";
import { logger } from "../../shared/logger.ts";
import { userStore, UsernameTakenError } from "../../store/userStore.ts";
import { savePushToken, saveWebPushSubscription } from "../../socket/push.ts";
import { webPushPublicKey } from "../../socket/webPush.ts";
import { evictUser } from "../../socket/socketRegistry.ts";
import { friendships } from "../../socket/friendships.ts";
import { trackStep } from "../../shared/usage.ts";
import { payload } from "../../shared/payload.ts";
import { track } from "../../shared/inFlight.ts";

/**
 * A rename with no ceiling is how one account cycles through names to impersonate others between
 * games. Keyed on the account rather than the address, because the address is shared by everyone
 * behind a household NAT and the limit is about the account's behaviour.
 *
 * A limiter rather than a `usernameChangedAt` column: `CLAUDE.md` orders a change by design, and
 * a column is the last resort. A player-visible "you can change this again in N days" would need
 * one, and that is its own ticket.
 */
export const renameLimiter = routeLimiter({
  name: "rename",
  windowMs: 24 * 60 * 60 * 1000,
  defaultMax: 5,
  envVar: "MURLAN_RENAME_RATE_LIMIT",
  keyBy: "session",
  message: payload("RENAME_RATE_LIMITED"),
});

// A crashing client can crash repeatedly. This is deliberately tight: enough
// to catch a crash loop starting, not enough for one device to flood the log.
// Registration happens once per visit to the Friends screen and once on
// logout. Anything beyond a handful a minute is not a phone registering.
//
// Keyed by account, not by address: the endpoint requires a session, so the
// account is the thing worth limiting, and an IP key would make one player on
// a shared network throttle everyone else behind it.
export const pushLimiter = routeLimiter({
  name: "push",
  windowMs: 60 * 1000,
  defaultMax: 10,
  keyBy: "session",
  message: payload("RATE_LIMITED"),
});

// No password is asked for: production sends no mail, so a player who forgot theirs could
// never leave (App Store 5.1.1(v)). Keyed by account, which is what a stolen session spends.
export const deleteAccountLimiter = routeLimiter({
  name: "deleteAccount",
  windowMs: 15 * 60 * 1000,
  defaultMax: 5,
  keyBy: "session",
  message: payload("RATE_LIMITED"),
});

// Every table the account touches, read in one request: generous for a person, tight for a script.
export const accountExportLimiter = routeLimiter({
  name: "accountExport",
  windowMs: 60 * 60 * 1000,
  defaultMax: 5,
  keyBy: "session",
  message: payload("RATE_LIMITED"),
});

/** By address: the link is opened with no session. */
export const exportDownloadLimiter = routeLimiter({
  name: "exportDownload",
  windowMs: 60 * 1000,
  defaultMax: 20,
  message: payload("RATE_LIMITED"),
});

export function mountAccount(app: Express): void {
  // The token rides the session so /api/auth/logout can withdraw it: a client
  // cold-started since registering no longer knows it.
  onSignedIn(app, "POST /api/push/token", pushLimiter, validate(PushTokenSchema), async (req, res, userId) => {
    const { token, platform, locale } = req.body;
    await savePushToken(userId, token, platform, locale ?? DEFAULT_LOCALE);
    req.session.pushToken = token;
    res.json({ ok: true });
  });

  onSignedIn(app, "GET /api/push/web", readLimiter, (_req, res) => {
    res.json({ publicKey: webPushPublicKey() });
  });

  onSignedIn(app, "POST /api/push/web", pushLimiter, validate(WebPushSubscriptionSchema), async (req, res, userId) => {
    const { endpoint, p256dh, auth, locale } = req.body;
    await saveWebPushSubscription(userId, { endpoint, p256dh, auth, locale: locale ?? DEFAULT_LOCALE });
    req.session.webPushEndpoint = endpoint;
    res.json({ ok: true });
  });

  // Nothing stores a username as history: `roundHistory.userId`, `round_replays.seats` and every
  // stats, rating and friends table key on the id, so each read projects whatever the name is
  // now. A rename is one column, with no backfill behind it. `round_replays.seats.name` is the
  // one stored copy, and `server/game/replays.ts` resolves it against the account on every read.
  //
  // Seated players keep the name the room was joined under — rewriting live room state mid-round
  // would change an opponent's name under the other players for no benefit. The table catches up
  // when the player next sits down.
  // Validation before the limiter: a body that fails the rule never renamed anything, and the
  // budget is there to bound name *cycling*. Spending it on typos would lock a player out of a
  // rename they never made.
  onSignedIn(app, "PATCH /api/users/me", validate(RenameSchema), renameLimiter, async (req, res, userId) => {
    const { username } = req.body;

    // Case-insensitively, by `users_username_lower_uq`. Comparing ids rather than names is what
    // lets a player recase their own: that lookup finds their own row.
    const holder = await userStore.getUserByUsername(username);
    if (holder && holder.id !== userId) {
      res.status(409).json({ ...payload("USERNAME_TAKEN") });
      return;
    }

    try {
      const user = await userStore.renameUser(userId, username);
      logger.info({ userId, username }, "User renamed");
      void track(friendships.shownTo(userId).then(friendships.changedFor));
      res.json(sessionUser(user));
    } catch (err) {
      // The check above and this write are not one transaction, so the name can be claimed in
      // between. The constraint is the authority; the check only makes the common case a clean 409.
      if (!(err instanceof UsernameTakenError)) throw err;
      res.status(409).json({ ...payload("USERNAME_TAKEN") });
    }
  });

  onSignedIn(app, "POST /api/users/me/tutorial-seen", readLimiter, async (_req, res, userId) => {
    // The endpoint is also a second device's catch-up write, which is no second start.
    if (await userStore.markTutorialSeen(userId)) trackStep("tutorial.started", userId);
    res.json({ ok: true });
  });

  onSignedIn(app, "POST /api/users/me/figure", readLimiter, validate(FigureSchema), async (req, res, userId) => {
    const user = await userStore.setFigure(userId, req.body.figure);
    void track(friendships.shownTo(userId).then(friendships.changedFor));
    res.json(sessionUser(user));
  });

  onSignedIn(app, "POST /api/users/me/friends-may-watch", readLimiter, validate(FriendsMayWatchSchema), async (req, res, userId) => {
    res.json(sessionUser(await userStore.setFriendsMayWatch(userId, req.body.allowed)));
  });

  onSignedIn(app, "GET /api/users/me/export", accountExportLimiter, async (_req, res, userId) => {
    const data = await exportAccount(userId);
    logger.info({ userId }, "Account data exported");
    res.set("Cache-Control", "no-store").json(data);
  });

  onSignedIn(app, "POST /api/users/me/export/link", accountExportLimiter, async (_req, res, userId) => {
    const token = await mintAuthToken(userId, "account_export", ACCOUNT_EXPORT_LINK_TTL_MS);
    res.set("Cache-Control", "no-store").json({ path: `/api/users/me/export/download?token=${token}` });
  });

  on(
    app,
    "GET /api/users/me/export/download",
    exportDownloadLimiter,
    validateQuery(AccountExportDownloadQuery, "INVALID_TOKEN"),
    async (req, res) => {
      const userId = await redeemAuthToken(req.query.token, "account_export");
      if (!userId) {
        res.status(400).json({ ...payload("INVALID_TOKEN") });
        return;
      }
      const data = await exportAccount(userId);
      logger.info({ userId }, "Account data exported by link");
      res
        .set("Cache-Control", "no-store")
        .attachment(accountExportName(data))
        .json(data);
    }
  );

  onSignedIn(app, "DELETE /api/users/me", deleteAccountLimiter, async (req, res, userId) => {
    try {
      const shownTo = await friendships.shownTo(userId);
      const seatedRoomIds = await deleteUser(userId);
      friendships.changedFor(shownTo);
      req.session.destroy(() => {});
      // After the delete has committed, never before: the account's live
      // socket outlives its session, and a seat still held by an id no `users`
      // row answers to fails every write the round's end makes for the whole
      // table.
      await evictUser(userId, seatedRoomIds);
      logger.info({ userId }, "User account deleted");
      res.json({ ...payload("ACCOUNT_DELETED") });
    } catch (err) {
      logger.error({ err }, "Delete user failed");
      res.status(500).json({ ...payload("ACCOUNT_DELETE_FAILED") });
    }
  });
}
