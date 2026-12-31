import type { Express, Request, RequestHandler, Response } from "express";
import type { User } from "../../../shared/schema.ts";
import {
  AddEmailSchema,
  ChangePasswordSchema,
  LoginSchema,
  RegisterSchema,
  RequestPasswordResetSchema,
  ResendVerificationSchema,
  ResetPasswordSchema,
  VerifyEmailSchema,
} from "../../../shared/httpSchemas.ts";
import { routeLimiter } from "../rateLimit.ts";
import { on, onSignedIn } from "../mount.ts";
import { validate } from "../validate.ts";
import { refuseSuspended, signedInUser } from "../access.ts";
import { sessionUser, signIn, SignInError } from "../accountSession.ts";
import {
  argon2QueueFull,
  hashPassword,
  markPasswordHashShed,
  PasswordHashQueueFullError,
  shedPasswordHash,
  spendVerifyCost,
  verifyPassword,
} from "../passwordHash.ts";
import { mailLocale, sendPasswordResetEmail, sendVerificationEmail } from "../accountMail.ts";
import { deleteUser } from "../deleteAccount.ts";
import { logger } from "../../shared/logger.ts";
import {
  checkAuthCode,
  claimEmail,
  redeemAuthCode,
  replaceAuthCode,
  renewEmailVerifyCode,
  replaceEmailVerifyCode,
  EMAIL_VERIFY_CODE_TTL_MS,
  PASSWORD_RESET_CODE_TTL_MS,
} from "../authTokens.ts";
import { EmailVerifiedError, userStore, UsernameTakenError } from "../../store/userStore.ts";
import { deletePushToken, deleteWebPushSubscription } from "../../socket/push.ts";
import { revokeAccountSockets } from "../../socket/socketRegistry.ts";
import { mintSocketTicket } from "../../socket/ticket.ts";
import { fieldPayloads, payload } from "../../shared/payload.ts";
import { track } from "../../shared/inFlight.ts";
import { passwordProblem } from "../../../shared/password.ts";

/**
 * An integration suite registers one throwaway account per seat and burns the
 * production budget in a few tables, which is what the env override exists
 * for — set before the app is imported, see tests/helpers/testServer.ts.
 *
 * Raised from the old 20: this is now a broad per-IP backstop shared by
 * register and login (#41) rather than login's only defense, so it has to
 * clear a whole office or carrier NAT's worth of normal traffic in a window
 * without tripping. What actually bounds one account's login attempts is
 * loginUsernameLimiter below.
 */
export const authLimiter = routeLimiter({
  name: "auth",
  windowMs: 15 * 60 * 1000,
  defaultMax: 100,
  envVar: "MURLAN_AUTH_RATE_LIMIT",
  message: payload("AUTH_RATE_LIMITED"),
});

/**
 * What both login limiters answer on trip: byte-for-byte the wrong-password
 * response below, including its timing. Skipping straight to a 401 would
 * return faster than a real password check does, and that gap is itself an
 * oracle — a request that comes back suspiciously fast is one this account's
 * password was never checked against, which tells an attacker they've already
 * exhausted the account's real guesses. See #41's PR description for the
 * measurement.
 */
const refuseLikeWrongPassword = async (_req: Request, res: Response) => {
  // A full queue sheds the decoy too; the body stays the wrong-password one,
  // since answering 429 here would name the limiter this handler exists to hide.
  await spendVerifyCost().catch((err: unknown) => {
    if (!(err instanceof PasswordHashQueueFullError)) throw err;
  });
  res.status(401).json({ ...payload("INVALID_CREDENTIALS") });
};

/**
 * First on every route that derives a password — ahead of its limiters, its
 * validation and its account lookup: a saturated hashing queue sheds with
 * 429 before any count is spent, any database read or any derivation, on
 * the queue's state alone, so the answer cannot tell a caller whether the
 * account it named exists and the shed burns no lockout or mail budget. A
 * derivation shed after this gate (the queue filled meanwhile) answers the
 * same 429 via `errorHandler`, and the limiters refund that one by its
 * mark (`markPasswordHashShed`).
 */
export const shedWhenHashQueueFull: RequestHandler = (_req, res, next) => {
  if (!argon2QueueFull()) return next();
  const shed = shedPasswordHash();
  markPasswordHashShed(res);
  res.status(429).set("Retry-After", String(shed.retryAfterSeconds)).json({ ...payload("RATE_LIMITED") });
};

/**
 * Login attempts at one account from one address (#41), on top of
 * `authLimiter`'s per-IP ceiling shared with register. The address is in the
 * key so that a stranger's wrong guesses cannot lock the player out: the
 * player's own address has its own budget.
 *
 * skipSuccessfulRequests: a correct login must never spend down the budget a
 * wrong one does — otherwise a user who logs in from several devices a day
 * could lock themselves out with no failed attempt in sight.
 */
export const loginUsernameLimiter = routeLimiter({
  name: "loginUsername",
  windowMs: 15 * 60 * 1000,
  defaultMax: 10,
  envVar: "MURLAN_LOGIN_USERNAME_RATE_LIMIT",
  keyBy: "username+ip",
  skipSuccessfulRequests: true,
  handler: refuseLikeWrongPassword,
});

/**
 * What bounds guesses at one account from many addresses. Mounted after
 * loginUsernameLimiter, so one address spends at most that limiter's budget of
 * this one, and it takes ten of them to lock an account.
 */
export const loginCeilingLimiter = routeLimiter({
  name: "loginCeiling",
  windowMs: 15 * 60 * 1000,
  defaultMax: 100,
  envVar: "MURLAN_LOGIN_USERNAME_CEILING",
  keyBy: "username",
  skipSuccessfulRequests: true,
  handler: refuseLikeWrongPassword,
});

/**
 * Per-email cap for POST /api/auth/request-password-reset (design doc,
 * Box 4) — mirrors loginUsernameLimiter's per-account shape, keyed on the
 * same case-insensitive form userStore.getUserByEmail looks up by. Unlike
 * loginUsernameLimiter, tripping this is not itself an oracle: the key is
 * whatever address the caller submitted, so a nonexistent address is
 * throttled on the identical schedule a real one is.
 */
export const passwordResetRequestLimiter = routeLimiter({
  name: "passwordResetRequest",
  windowMs: 15 * 60 * 1000,
  defaultMax: 5,
  envVar: "MURLAN_PASSWORD_RESET_REQUEST_RATE_LIMIT",
  keyBy: "email",
  message: payload("RATE_LIMITED"),
});

/** Attempts at any reset code from one address. */
export const resetPasswordLimiter = routeLimiter({
  name: "resetPassword",
  windowMs: 60 * 1000,
  defaultMax: 20,
  envVar: "MURLAN_RESET_PASSWORD_RATE_LIMIT",
  message: payload("RATE_LIMITED"),
});

/**
 * Per-account bound on POST /api/auth/change-password (#892) — the route
 * carried no limiter at all, so an authenticated caller could spend a
 * password check's cost against a wrong currentPassword without
 * limit. skipSuccessfulRequests mirrors loginUsernameLimiter's reasoning: a
 * person legitimately changing their password twice must not spend the
 * budget a wrong currentPassword does.
 *
 * No decoy check here, unlike loginUsernameLimiter: that one exists because a
 * fast 401 tells an *anonymous* attacker they have exhausted an account's
 * guesses. This route is already authenticated as the account it is
 * guessing at, so there is no oracle to close.
 */
export const changePasswordLimiter = routeLimiter({
  name: "changePassword",
  windowMs: 15 * 60 * 1000,
  defaultMax: 10,
  envVar: "MURLAN_CHANGE_PASSWORD_RATE_LIMIT",
  keyBy: "session",
  skipSuccessfulRequests: true,
  message: payload("RATE_LIMITED"),
});

/**
 * Verification mail to one address, whichever route sends it and whichever
 * account asks: register, add-email and resend-verification spend one budget,
 * since a budget per route or per account grows with each account an attacker
 * registers at a victim's address. Keying on the submitted address is not
 * itself an oracle: a nonexistent address is throttled on the identical
 * schedule a real one is.
 */
export const verificationMailLimiter = routeLimiter({
  name: "verificationMail",
  windowMs: 15 * 60 * 1000,
  defaultMax: 5,
  envVar: "MURLAN_VERIFICATION_MAIL_RATE_LIMIT",
  keyBy: "email",
  message: payload("RATE_LIMITED"),
});

/** Notes the caller's account in `res.locals.codeHolderId` when the submitted address is its own. */
const findCodeHolder: RequestHandler = async (req, res, next) => {
  const user = req.session.userId ? await userStore.getUser(req.session.userId) : undefined;
  if (user?.email?.toLowerCase() === req.body.email.toLowerCase()) res.locals.codeHolderId = user?.id;
  next();
};

const heldCode = (_req: Request, res: Response) => res.locals.codeHolderId !== undefined;

/**
 * Wrong codes for one address from anyone but its signed-in owner, whom `authLimiter` alone bounds.
 * The client address is in the key so that nobody else's tries count against an owner who reads the
 * mail on a device with no session.
 */
export const verifyCodeLimiter = routeLimiter({
  name: "verifyCode",
  windowMs: 15 * 60 * 1000,
  defaultMax: 5,
  keyBy: "email+ip",
  skipSuccessfulRequests: true,
  skip: heldCode,
  message: payload("RATE_LIMITED"),
});

/**
 * Mail asked for from one address, whichever route sends it: an hour's worth for a household or an
 * office. Last on each route, so a request an earlier layer refused counts nothing. A password reset counts
 * whether or not its address has an account, since the answer may not tell. A sign-up past the limit
 * still makes its account and only goes unmailed: the player can ask for the code again later.
 */
export const mailLimiter = routeLimiter({
  name: "mail",
  windowMs: 60 * 60 * 1000,
  defaultMax: 20,
  envVar: "MURLAN_MAIL_RATE_LIMIT",
  handler: (req, res, next) => {
    if (req.path !== "/api/auth/register") return void res.status(429).json({ ...payload("RATE_LIMITED") });
    res.locals.unmailed = true;
    next();
  },
});

/**
 * Ahead of `verificationMailLimiter`, so a sign-up that mails nothing spends none of the address's
 * budget. `authLimiter` runs first and bounds how many names one caller can try.
 */
const refuseTakenUsername: RequestHandler = async (req, res, next) => {
  if (await userStore.getUserByUsername(req.body.username)) {
    res.status(409).json({ ...fieldPayloads({ username: payload("USERNAME_TAKEN") }) });
    return;
  }
  next();
};

/** Ahead of the mail limiters, so a request that mails nothing spends none of their budget. */
const refuseVerified: RequestHandler = (_req, res, next) => {
  if (!signedInUser(res).emailVerifiedAt) return next();
  res.status(409).json({ ...payload("EMAIL_ALREADY_VERIFIED") });
};

/** An administrator's address is what opens /admin (`POST /admin/link`), so a session alone may not choose it. */
const refuseAdministrator: RequestHandler = (_req, res, next) => {
  if (signedInUser(res).isAdmin) return void res.sendStatus(403);
  next();
};

/** Resolves the unverified address a resend would mail, for `verificationMailLimiter` to key on. */
const findUnverifiedEmail: RequestHandler = (_req, res, next) => {
  const user = signedInUser(res);
  if (!user.email) {
    res.status(409).json({ ...payload("EMAIL_NOT_SET") });
    return;
  }
  res.locals.email = user.email;
  res.locals.username = user.username;
  next();
};

// One ticket per native connection attempt, including every reconnect, so this
// has to tolerate a flapping mobile connection while still being bounded.
export const ticketLimiter = routeLimiter({
  name: "ticket",
  windowMs: 60 * 1000,
  defaultMax: 60,
  envVar: "MURLAN_TICKET_RATE_LIMIT",
  keyBy: "session",
  message: payload("RATE_LIMITED"),
});

// Register's regenerate and save both write the new session only after the
// user row already exists, so either one failing leaves the same orphan: the
// account is created but unreachable, and its username is permanently taken.
// Both failure paths call this so the rollback isn't duplicated.
export async function rollbackRegistration(req: Request, userId: string, res: Response) {
  await deleteUser(userId).catch((cleanupErr) =>
    logger.error({ err: cleanupErr, userId }, "Failed to roll back orphaned registration")
  );
  // express-session retries the save at `res.end` for as long as a session is
  // attached, and the save is what just failed.
  await new Promise<void>((resolve) =>
    req.session.destroy((destroyErr) => {
      if (destroyErr) logger.error({ err: destroyErr, userId }, "Failed to drop the session after a failed registration");
      resolve();
    })
  );
  res.status(500).json({ ...payload("INTERNAL_SERVER_ERROR") });
}

export function mountAuth(app: Express): void {
  // #897: neutral about the address by construction, not by matching a decoy. There is no
  // pre-check and no separate "taken" branch — createUser is attempted
  // directly, and a taken-but-unverified address succeeds exactly like a
  // free one (users_email_verified_lower_uq only constrains a *verified*
  // email), so both cases regenerate the same session, mint the same
  // verification token and answer with the same body. `EmailTakenError` is
  // deliberately not caught here: `createUser` never raises it on the
  // baseline schema (the only unique index on email is the partial,
  // verified-only one, and a new account's own row is always unverified), so
  // seeing it means the database does not hold the baseline — that must fail
  // loudly (a 500) rather than degrade into a second, session-less
  // registration outcome that a client cannot tell apart from success.
  on(app, "POST /api/auth/register", shedWhenHashQueueFull, authLimiter, validate(RegisterSchema), refuseTakenUsername, verificationMailLimiter, mailLimiter, async (req, res) => {
    const { username, password, email, locale } = req.body;

    const passwordHash = await hashPassword(password);
    let user: User;
    try {
      user = await userStore.createUser({ username, password: passwordHash, email });
    } catch (err) {
      if (err instanceof UsernameTakenError) {
        res.status(409).json({ ...fieldPayloads({ username: payload("USERNAME_TAKEN") }) });
        return;
      }
      throw err;
    }

    try {
      await signIn(req, user.id);
    } catch (err) {
      if (!(err instanceof SignInError)) throw err;
      logger.error({ err: err.cause }, `Session ${err.stage} failed on register`);
      await rollbackRegistration(req, user.id, res);
      return;
    }
    logger.info({ userId: user.id, username }, "User registered");
    // The client learns who it signed in as from GET /api/auth/me, not
    // from this body — a user object in one branch and not the other is
    // the oracle restated (#897).
    res.status(202).json({ ...payload("CHECK_YOUR_EMAIL") });
    if (res.locals.unmailed) return void logger.info({ userId: user.id }, "Registered past the mail limit, no code sent");
    // A provider outage must not block signup — mint and fire without
    // awaiting the send, and only after the reply: the mint is an INSERT,
    // and doing it before the reply would reopen the timing gap #897
    // exists to close.
    void track(
      replaceEmailVerifyCode({ userId: user.id, email, ttlMs: EMAIL_VERIFY_CODE_TTL_MS })
        .then((code) => sendVerificationEmail(email, username, code, user.id, mailLocale(locale)))
        .catch((err) => logger.error({ err, userId: user.id }, "Failed to mint the verification code"))
    );
  });

  on(app, "POST /api/auth/login", shedWhenHashQueueFull, authLimiter, validate(LoginSchema), loginUsernameLimiter, loginCeilingLimiter, async (req, res) => {
    const { username, password } = req.body;

    const user = await userStore.getUserByUsername(username);
    if (!user) {
      res.status(401).json({ ...payload("INVALID_CREDENTIALS") });
      return;
    }

    const { ok, outdated } = await verifyPassword(password, user.password);
    if (!ok) {
      res.status(401).json({ ...payload("INVALID_CREDENTIALS") });
      return;
    }
    if (user.suspendedAt) {
      refuseSuspended(res);
      return;
    }

    try {
      await signIn(req, user.id);
    } catch (err) {
      if (!(err instanceof SignInError)) throw err;
      logger.error({ err: err.cause }, `Session ${err.stage} failed on login`);
      res.status(500).json({ ...payload("INTERNAL_SERVER_ERROR") });
      return;
    }
    logger.info({ userId: user.id, username }, "User logged in");
    res.json(sessionUser(user));
    if (outdated) {
      void track(
        hashPassword(password)
          .then((hash) => userStore.upgradePasswordHash(user.id, user.password!, hash))
          .catch((err) => logger.error({ err, userId: user.id }, "Failed to upgrade a password hash"))
      );
    }
  });

  on(app, "POST /api/auth/logout", async (req, res) => {
    const { userId, pushToken, webPushEndpoint } = req.session;
    const sid = req.sessionID;
    // Before the destroy: a delete that throws must leave the session standing,
    // since the client then keeps both.
    if (userId && pushToken) await deletePushToken(userId, pushToken);
    if (userId && webPushEndpoint) await deleteWebPushSubscription(userId, webPushEndpoint);
    req.session.destroy(async (destroyErr) => {
      // The session still stands, so the client keeps it — and its sockets.
      if (destroyErr) {
        logger.error({ err: destroyErr, userId }, "Session destroy failed on logout");
        res.status(500).json({ ...payload("INTERNAL_SERVER_ERROR") });
        return;
      }
      if (userId) await revokeAccountSockets(userId, { onlySid: sid });
      res.json({ ok: true });
    });
  });

  onSignedIn(app, "GET /api/auth/me", (_req, res) => {
    res.json(sessionUser(signedInUser(res)));
  });

  // A live session alone is not proof of intent to change a credential. Whoever asks is already
  // signed in, so naming the wrong field gives away nothing login keeps quiet about.
  onSignedIn(app, "POST /api/auth/change-password", shedWhenHashQueueFull, changePasswordLimiter, validate(ChangePasswordSchema), async (req, res, userId) => {
    const { currentPassword, newPassword } = req.body;

    const user = signedInUser(res);
    const { ok } = await verifyPassword(currentPassword, user.password);
    if (!ok) {
      res.status(401).json({ ...fieldPayloads({ currentPassword: payload("WRONG_CURRENT_PASSWORD") }) });
      return;
    }
    if (passwordProblem(newPassword, user.username) === "matchesUsername") {
      res.status(400).json({ ...fieldPayloads({ newPassword: payload("PASSWORD_MATCHES_USERNAME") }) });
      return;
    }

    const passwordHash = await hashPassword(newPassword);
    await userStore.changePassword(userId, passwordHash, req.sessionID);
    await revokeAccountSockets(userId, { exceptSid: req.sessionID });
    logger.info({ userId }, "Password changed");
    res.json({ ok: true });
  });

  // Gives an account its address, or another in place of one it has not verified. Whether the address is
  // anybody else's is never said here: that surfaces as this claim is verified.
  // docs/adr/0007-account-recovery-email-verification-and-password-reset.md, Box 1.
  onSignedIn(app, "POST /api/auth/add-email", validate(AddEmailSchema), refuseVerified, refuseAdministrator, verificationMailLimiter, mailLimiter, async (req, res, userId) => {
    const { email, locale } = req.body;

    let claim: Awaited<ReturnType<typeof claimEmail>>;
    try {
      claim = await claimEmail({ userId, email, ttlMs: EMAIL_VERIFY_CODE_TTL_MS });
    } catch (err) {
      if (!(err instanceof EmailVerifiedError)) throw err;
      res.status(409).json({ ...payload("EMAIL_ALREADY_VERIFIED") });
      return;
    }
    sendVerificationEmail(email, claim.user.username, claim.code, userId, mailLocale(locale));
    logger.info({ userId }, "Email set, pending verification");
    res.json(sessionUser(claim.user));
  });

  // Public: the code plus the email it was sent to is the credential
  // (server/http/authTokens.ts), not the session — reachable signed-out, the same
  // as the redeem this replaces. A hit resolves the userId from the matched
  // row itself, and a signed-out miss does the same work whether or not the
  // address has an account.
  on(app, "POST /api/auth/verify-email", authLimiter, validate(VerifyEmailSchema), findCodeHolder, verifyCodeLimiter, async (req, res) => {
    const { email, code } = req.body;
    const userId = await redeemAuthCode({ email, purpose: "email_verify", code, holderId: res.locals.codeHolderId });
    if (!userId) {
      res.status(400).json({ ...payload("INVALID_TOKEN") });
      return;
    }
    const result = await userStore.markEmailVerified(userId, email);
    if (result === "not_found") {
      // #894 review, finding 3: the account this token names is gone, or its
      // own email claim already is (a second outstanding token, redeemed
      // after the first already cleared it) — either way there is nothing
      // left to verify, or it now claims a different address than the code
      // was minted for. Same generic failure the redeem step above uses.
      logger.info({ userId }, "Email verification token redeemed nothing left to verify");
      res.status(400).json({ ...payload("INVALID_TOKEN") });
      return;
    }
    if (result === "lost_race") {
      // #897: another account proved control of this mailbox first — this
      // one's claim is already cleared by markEmailVerified, not colliding
      // with users_email_verified_lower_uq.
      logger.info({ userId }, "Email verification lost the race to a different account");
      res.status(409).json({ ...payload("EMAIL_VERIFIED_ELSEWHERE") });
      return;
    }
    logger.info({ userId }, "Email verified");
    res.json({ ok: true });
  });

  /**
   * #893: without this, a mint older than its TTL (EMAIL_VERIFY_CODE_TTL_MS)
   * leaves an account with no code to verify its address by. Same replace-the-code shape as add-email,
   * keyed on the session rather than a submitted address: the address to
   * resend to is the one already on the caller's own row.
   */
  onSignedIn(
    app,
    "POST /api/auth/resend-verification",
    validate(ResendVerificationSchema),
    refuseVerified,
    findUnverifiedEmail,
    verificationMailLimiter,
    mailLimiter,
    async (req, res, userId) => {
      const { email, username } = res.locals as { email: string; username: string };
      let renewed: Awaited<ReturnType<typeof renewEmailVerifyCode>>;
      try {
        renewed = await renewEmailVerifyCode({ userId, email, ttlMs: EMAIL_VERIFY_CODE_TTL_MS });
      } catch (err) {
        if (!(err instanceof EmailVerifiedError)) throw err;
        res.status(409).json({ ...payload("EMAIL_ALREADY_VERIFIED") });
        return;
      }
      sendVerificationEmail(renewed.email, username, renewed.code, userId, mailLocale(req.body?.locale));
      logger.info({ userId }, "Verification email resent");
      res.json({ ok: true });
    }
  );

  // Enumeration-safe by design
  // (docs/adr/0007-account-recovery-email-verification-and-password-reset.md,
  // Box 5): identical 200 { ok: true } whether or not
  // the address matches a verified account, and the branch then costs one
  // indexed `users` lookup either way, which is the only work that happens
  // before the reply — the mint and the send both run after it, so neither
  // can be timed. An unverified email is deliberately treated the same as
  // no account at all: verified-email is load-bearing here, not a
  // formality (an unverified address that could reset is
  // registration-then-takeover of someone else's account).
  on(
    app,
    "POST /api/auth/request-password-reset",
    authLimiter,
    validate(RequestPasswordResetSchema),
    passwordResetRequestLimiter,
    mailLimiter,
    async (req, res) => {
      const { email, locale } = req.body;
      const user = await userStore.getVerifiedUserByEmail(email);
      res.json({ ok: true });
      if (!user?.emailVerifiedAt) return;
      // Not awaited: the request this reply belonged to is already done, so
      // a rejection here has no caller left to reach it except this catch.
      void track(
        replaceAuthCode({ userId: user.id, email: user.email!, purpose: "password_reset", ttlMs: PASSWORD_RESET_CODE_TTL_MS })
          .then((code) => sendPasswordResetEmail(user.email!, user.username, code, user.id, mailLocale(locale)))
          .catch((err) => logger.error({ err, userId: user.id }, "Failed to mint the reset code"))
      );
    }
  );

  // Public: address and code are the credential, same as verify-email above.
  // One generic failure for unknown/expired/used/unverified alike — which of
  // those it was is not this caller's business.
  on(
    app,
    "POST /api/auth/reset-password",
    shedWhenHashQueueFull,
    resetPasswordLimiter,
    validate(ResetPasswordSchema),
    async (req, res) => {
      const { email, code, newPassword } = req.body;
      const credential = { email, code, purpose: "password_reset" as const };
      const owner = await userStore.getVerifiedUserByEmail(email);
      if (!owner || !(await checkAuthCode({ ...credential, holderId: owner.id }))) {
        res.status(400).json({ ...payload("INVALID_RESET_TOKEN") });
        return;
      }
      if (owner.suspendedAt) {
        refuseSuspended(res);
        return;
      }
      if (passwordProblem(newPassword, owner.username) === "matchesUsername") {
        res.status(400).json({ ...fieldPayloads({ newPassword: payload("PASSWORD_MATCHES_USERNAME") }) });
        return;
      }
      // Hashed before the code is redeemed: a derivation shed at the queue
      // bound must leave the code alive for the retry it asks for.
      const passwordHash = await hashPassword(newPassword);
      const userId = await redeemAuthCode({ ...credential, holderId: owner.id });
      const user = userId ? await userStore.getUser(userId) : undefined;
      if (!user?.emailVerifiedAt) {
        res.status(400).json({ ...payload("INVALID_RESET_TOKEN") });
        return;
      }

      await userStore.resetPassword(user.id, passwordHash);
      await revokeAccountSockets(user.id);
      logger.info({ userId: user.id }, "Password reset");
      res.json({ ok: true });
    }
  );

  // Mints the short-lived, single-use ticket the socket handshake accepts in
  // place of a session cookie (native clients do not send cookies on upgrade).
  onSignedIn(app, "POST /api/auth/socket-ticket", ticketLimiter, (req, res, userId) => {
    const { ticket, expiresAt } = mintSocketTicket(userId, req.sessionID);
    res.json({ ticket, expiresAt });
  });
}
