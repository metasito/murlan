import type { NextFunction, Request, Response } from "express";
import type { User } from "../../shared/schema.ts";
import { userStore } from "../store/userStore.ts";
import { renderAdminDoor } from "./adminPage.ts";
import { now } from "./clock.ts";
import { payload } from "../shared/payload.ts";

/**
 * A session is not enough: one can outlive its account, or be written back by a request in flight
 * when a suspension deleted it. The row it reads is `signedInUser`'s.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const user = req.session.userId ? await userStore.getUser(req.session.userId) : undefined;
  if (!user) {
    res.status(401).json({ ...payload("NOT_AUTHENTICATED") });
    return;
  }
  if (user.suspendedAt) {
    refuseSuspended(res);
    return;
  }
  res.locals.user = user;
  next();
}

/** The caller's row, on a route behind `requireAuth` or `requireOwner`. */
export const signedInUser = (res: Response): User => res.locals.user as User;

/**
 * The owner, and nobody else. `requireAuth` alone is not enough here: this is
 * a new authenticated surface over everyone's data, not another player route.
 *
 * 404 rather than 403 for both the signed-out and the signed-in-but-not-owner
 * case, so the page's existence is not something an ordinary account can
 * confirm. It is not linked from the app bundle either.
 *
 * Signed in is only the first step: `requireAdmin` is the guard of everything behind the door, and
 * this one of the way through it alone.
 */
export async function requireOwner(req: Request, res: Response, next: NextFunction): Promise<void> {
  const userId = req.session.userId;
  if (!userId) {
    res.status(404).type("text/plain").send("Not found");
    return;
  }
  const user = await userStore.getUser(userId);
  if (!user?.isAdmin) {
    res.status(404).type("text/plain").send("Not found");
    return;
  }
  res.locals.user = user;
  next();
}

/** The owner, on a session that a link mailed to them has confirmed (`POST /admin/link`). */
export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  await requireOwner(req, res, () => {
    if ((req.session.adminUntil ?? 0) > now()) return next();
    res.status(403).type("html").send(renderAdminDoor(signedInUser(res).emailVerifiedAt !== null));
  });
}

/** 401, never 403: it is the one status a client ends its session on, instead of asking again. */
export function refuseSuspended(res: Response): void {
  res.status(401).json({ ...payload("ACCOUNT_SUSPENDED") });
}
