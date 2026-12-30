import type { Express, RequestHandler } from "express";
import { AppleSignInSchema } from "../../../shared/httpSchemas.ts";
import type { User } from "../../../shared/schema.ts";
import { EmailTakenError, uniqueViolation, UsernameTakenError, userStore } from "../../store/userStore.ts";
import { logger } from "../../shared/logger.ts";
import { track } from "../../shared/inFlight.ts";
import { fieldPayloads, payload } from "../../shared/payload.ts";
import { refuseSuspended } from "../access.ts";
import { sessionUser, signIn, SignInError } from "../accountSession.ts";
import { AppleUnavailableError, storeAppleToken, verifyAppleIdentity, type AppleIdentity } from "../appleTokens.ts";
import { now } from "../clock.ts";
import { on } from "../mount.ts";
import { verifyPassword } from "../passwordHash.ts";
import { routeLimiter } from "../rateLimit.ts";
import { validate } from "../validate.ts";
import { authLimiter, rollbackRegistration, shedWhenHashQueueFull } from "./auth.ts";

/**
 * Password guesses at the account holding one address. Whoever makes them already holds Apple's
 * token for that address, so a budget per address locks out nobody else.
 */
export const appleLinkLimiter = routeLimiter({
  name: "appleLink",
  windowMs: 15 * 60 * 1000,
  defaultMax: 10,
  keyBy: "email",
  skipSuccessfulRequests: true,
  skip: (req, res) => req.body.password === undefined || res.locals.email === undefined,
  message: payload("RATE_LIMITED"),
});

const verifyIdentity: RequestHandler = async (req, res, next) => {
  try {
    const identity = await verifyAppleIdentity(req.body.identityToken);
    if (!identity) {
      res.status(401).json({ ...payload("APPLE_TOKEN_INVALID") });
      return;
    }
    Object.assign(res.locals, identity);
  } catch (err) {
    if (!(err instanceof AppleUnavailableError)) throw err;
    logger.error({ err }, "Apple's sign-in keys are unreachable");
    res.status(503).json({ ...payload("APPLE_UNAVAILABLE") });
    return;
  }
  next();
};

type Outcome =
  | { kind: "known" | "created"; user: User }
  | { kind: "linkRequired" | "wrongPassword" | "usernameRequired" | "usernameTaken" };

/** Every write is decided by a constraint, and one lost to a concurrent request is resolved again on what that request left. */
async function resolveAccount(identity: AppleIdentity, username?: string, password?: string): Promise<Outcome> {
  const { subject, email } = identity;
  const known = await userStore.getUserByAppleSub(subject);
  if (known) return { kind: "known", user: known };

  const holder = email ? await userStore.getVerifiedUserByEmail(email) : undefined;
  // A second tap's twin made this account since the lookup by subject.
  if (holder?.appleSub === subject) return { kind: "known", user: holder };
  if (holder && email) {
    if (password === undefined) return { kind: "linkRequired" };
    if (!(await verifyPassword(password, holder.password)).ok) return { kind: "wrongPassword" };
    if (holder.suspendedAt) return { kind: "known", user: holder };
    try {
      const user = await userStore.linkApple(holder.id, email, subject);
      if (user) {
        logger.info({ userId: user.id }, "Apple linked to an account");
        return { kind: "known", user };
      }
    } catch (err) {
      if (!uniqueViolation(err)?.includes("apple_sub")) throw err;
    }
    return resolveAccount(identity, username, password);
  }

  if (username === undefined) return { kind: "usernameRequired" };
  try {
    const user = await userStore.createUser({
      username,
      appleSub: subject,
      ...(email && { email, emailVerifiedAt: new Date(now()) }),
    });
    return { kind: "created", user };
  } catch (err) {
    if (err instanceof UsernameTakenError) {
      // A second tap's twin took the name for this same Apple account.
      const twin = await userStore.getUserByAppleSub(subject);
      return twin ? { kind: "known", user: twin } : { kind: "usernameTaken" };
    }
    if (!(err instanceof EmailTakenError) && !uniqueViolation(err)?.includes("apple_sub")) throw err;
    return resolveAccount(identity, username, password);
  }
}

/** Decisions: docs/adr/0041-sign-in-with-apple.md. */
export function mountAppleAuth(app: Express): void {
  on(app, "POST /api/auth/apple", shedWhenHashQueueFull, authLimiter, validate(AppleSignInSchema), verifyIdentity, appleLinkLimiter, async (req, res) => {
    const { authorizationCode, username, password } = req.body;
    const identity = res.locals as AppleIdentity;

    const outcome = await resolveAccount(identity, username, password);
    switch (outcome.kind) {
      case "linkRequired":
        res.status(409).json({ ...payload("APPLE_LINK_REQUIRED") });
        return;
      case "wrongPassword":
        res.status(401).json({ ...fieldPayloads({ password: payload("INVALID_CREDENTIALS") }) });
        return;
      case "usernameRequired":
        res.status(409).json({ ...payload("APPLE_USERNAME_REQUIRED") });
        return;
      case "usernameTaken":
        res.status(409).json({ ...fieldPayloads({ username: payload("USERNAME_TAKEN") }) });
        return;
    }
    const { kind, user } = outcome;
    if (user.suspendedAt) {
      refuseSuspended(res);
      return;
    }

    try {
      await signIn(req, user.id);
    } catch (err) {
      if (!(err instanceof SignInError)) throw err;
      logger.error({ err: err.cause }, `Session ${err.stage} failed on Apple sign-in`);
      if (kind === "created") await rollbackRegistration(req, user.id, res);
      else res.status(500).json({ ...payload("INTERNAL_SERVER_ERROR") });
      return;
    }
    logger.info({ userId: user.id, username: user.username }, kind === "created" ? "User registered with Apple" : "User logged in with Apple");
    res.json(sessionUser(user));
    // After the reply: the code only buys the token a deletion revokes, and Apple may be slow.
    if (authorizationCode) void track(storeAppleToken(user.id, identity.subject, authorizationCode));
  });
}
