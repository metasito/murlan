import { now } from "../http/clock.ts";
import { eq, and, desc, sql, isNull, isNotNull } from "drizzle-orm";
import { db, transaction, type Database, type Tx } from "./db.ts";
import { pushTokens, roomPlayers, users, webPushSubscriptions } from "../../shared/schema.ts";
import type { User, InsertUser } from "../../shared/schema.ts";
import { usernameProblem } from "../../shared/username.ts";
import { randomCode } from "./codes.ts";
import { recordLastSeen } from "./lastSeen.ts";

/** The constraint a 23505 names, or undefined if the error is something else. */
export function uniqueViolation(err: unknown): string | undefined {
  for (let e = err; e; e = (e as { cause?: unknown }).cause) {
    const { code, constraint } = e as { code?: string; constraint?: string };
    if (code === "23505" && constraint) return constraint;
  }
  return undefined;
}

/** The pre-check at POST /api/auth/register cannot see a concurrent insert. */
export class UsernameTakenError extends Error {
  constructor() {
    super("Username already taken");
  }
}

/** The account's address is verified, and no longer replaced by a claim to another. */
export class EmailVerifiedError extends Error {
  constructor() {
    super("Email already verified");
    this.name = "EmailVerifiedError";
  }
}

/** Same shape as UsernameTakenError, for the email's own unique index. */
export class EmailTakenError extends Error {
  constructor() {
    super("Email already registered");
  }
}

export interface SuspendedAccount {
  id: string;
  username: string;
  suspendedAt: Date | null;
}

/** Newest first, for /admin. */
export function suspendedAccounts(database: Database, limit: number): Promise<SuspendedAccount[]> {
  return database
    .select({ id: users.id, username: users.username, suspendedAt: users.suspendedAt })
    .from(users)
    .where(isNotNull(users.suspendedAt))
    .orderBy(desc(users.suspendedAt))
    .limit(limit);
}

export const userStore = {
  async getUser(id: string) {
    const [user] = await db().select().from(users).where(eq(users.id, id));
    return user;
  },

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db()
      .select()
      .from(users)
      .where(sql`lower(${users.username}) = lower(${username})`);
    return user;
  },

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db()
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = lower(${email})`);
    return user;
  },

  /**
   * request-password-reset's lookup. `users_email_lower_uq` used to make
   * `getUserByEmail` safe here; #897 replaced it with a *partial* unique
   * index (verified rows only), so any number of unverified accounts may
   * now share an address and `getUserByEmail`'s bare `[0]` returns whichever
   * one the planner happens to hand back — silently answering for the wrong
   * account (#900 review, finding 1). Scoping to `emailVerifiedAt IS NOT
   * NULL` is exactly the predicate the partial index enforces uniqueness
   * over, so this can never return more than the one account that owns the
   * address.
   */
  async getVerifiedUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db()
      .select()
      .from(users)
      .where(and(sql`lower(${users.email}) = lower(${email})`, isNotNull(users.emailVerifiedAt)));
    return user;
  },

  async getUserByAppleSub(appleSub: string): Promise<User | undefined> {
    const [user] = await db().select().from(users).where(eq(users.appleSub, appleSub));
    return user;
  },

  /**
   * Undefined when the account no longer holds `email` verified. Another account taking `appleSub`
   * meanwhile is a unique violation. The refresh token is the previous Apple account's, so it goes.
   */
  async linkApple(userId: string, email: string, appleSub: string): Promise<User | undefined> {
    const [user] = await db()
      .update(users)
      .set({ appleSub, appleRefreshToken: null })
      .where(and(eq(users.id, userId), sql`lower(${users.email}) = lower(${email})`, isNotNull(users.emailVerifiedAt)))
      .returning();
    return user;
  },

  /** False when the account is gone or linked to another Apple account by now. */
  async setAppleRefreshToken(userId: string, appleSub: string, token: string): Promise<boolean> {
    const { rowCount } = await db()
      .update(users)
      .set({ appleRefreshToken: token })
      .where(and(eq(users.id, userId), eq(users.appleSub, appleSub)));
    return rowCount === 1;
  },

  async createUser(insertUser: InsertUser): Promise<User> {
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        const friendCode = randomCode(6);
        const [user] = await db()
          .insert(users)
          .values({ ...insertUser, friendCode })
          .returning();
        if (!user) throw new Error("createUser: insert returned no row");
        return user;
      } catch (err) {
        // drizzle-orm wraps the driver error in a DrizzleQueryError, so the
        // constraint name is on the cause, not on what was thrown.
        const violated = uniqueViolation(err);
        if (violated?.includes("friend_code") && attempt < 9) continue;
        if (violated?.includes("username")) throw new UsernameTakenError();
        if (violated?.includes("email")) throw new EmailTakenError();
        throw err;
      }
    }
    throw new Error("Failed to generate unique friend code");
  },

  /**
   * Set by the token redemption that proved control of the mailbox.
   * "lost_race" is a different account already having verified this address
   * first — `users_email_verified_lower_uq` (#897) is the actual arbiter of
   * that, so this account's own claim is cleared rather than left collided
   * with it. "not_found" is anything that leaves no row to update: the
   * account no longer exists, or its own email claim is already gone (a
   * prior race, or a second outstanding token — #894 review, finding 3 —
   * redeemed after the first already cleared it). Scoping the UPDATE to
   * `email IS NOT NULL` is what makes that second case return "not_found"
   * instead of silently re-verifying a claim that no longer exists. `email`
   * is the address the redeemed code was minted for: a claim that has since
   * moved to another address is "not_found", never verified by that code.
   */
  async markEmailVerified(userId: string, email: string): Promise<"verified" | "lost_race" | "not_found"> {
    const ownClaim = and(eq(users.id, userId), sql`lower(${users.email}) = lower(${email})`);
    try {
      const [row] = await db()
        .update(users)
        .set({ emailVerifiedAt: new Date(now()) })
        .where(ownClaim)
        .returning({ id: users.id });
      return row ? "verified" : "not_found";
    } catch (err) {
      if (!uniqueViolation(err)?.includes("email")) throw err;
      await db().update(users).set({ email: null }).where(ownClaim);
      return "lost_race";
    }
  },

  /**
   * An unverified claim, so `users_email_verified_lower_uq` has nothing to refuse: a clash
   * with an address verified elsewhere surfaces when this claim is verified, not here.
   */
  async setUnverifiedEmail(tx: Tx, userId: string, email: string): Promise<User> {
    const [user] = await tx.update(users).set({ email }).where(and(eq(users.id, userId), isNull(users.emailVerifiedAt))).returning();
    if (!user) throw new EmailVerifiedError();
    return user;
  },

  async unverifiedEmail(tx: Tx, userId: string): Promise<string> {
    const [user] = await tx.select({ email: users.email }).from(users).where(and(eq(users.id, userId), isNull(users.emailVerifiedAt)));
    if (!user?.email) throw new EmailVerifiedError();
    return user.email;
  },

  /**
   * Throws `UsernameTakenError` when the name is another account's. Both unique constraints can
   * raise it — the column's own, and `users_username_lower_uq` on `lower(username)` — so a caller
   * that checked first still has to catch: the check and the write are not one transaction.
   */
  async renameUser(userId: string, username: string): Promise<User> {
    try {
      const [user] = await db()
        .update(users)
        .set({ username })
        .where(eq(users.id, userId))
        .returning();
      if (!user) throw new Error("renameUser: no such user");
      return user;
    } catch (err) {
      if (uniqueViolation(err)?.includes("username")) throw new UsernameTakenError();
      throw err;
    }
  },

  /** The same password under a newer hash, so sessions stand. Only over `from`: a password changed meanwhile wins. */
  async upgradePasswordHash(userId: string, from: string, to: string): Promise<void> {
    await db()
      .update(users)
      .set({ password: to })
      .where(and(eq(users.id, userId), eq(users.password, from)));
  },

  /**
   * `deleteAccount.ts`'s own `DELETE FROM session WHERE sess->>'userId'`
   * idiom, narrowed by `sid != keepSid` so the session the request itself
   * arrived on survives the clear.
   */
  async changePassword(userId: string, passwordHash: string, keepSid: string): Promise<void> {
    await transaction(async (tx) => {
      await tx.update(users).set({ password: passwordHash }).where(eq(users.id, userId));
      await tx.execute(
        sql`DELETE FROM session WHERE sess->>'userId' = ${userId} AND sid != ${keepSid}`
      );
      // A push token has no session to tie it to; the kept device registers again.
      await tx.delete(pushTokens).where(eq(pushTokens.userId, userId));
      await tx.delete(webPushSubscriptions).where(eq(webPushSubscriptions.userId, userId));
    });
  },

  /**
   * Box 6: unlike `changePassword`, a reset is never made from within a live
   * session, so there is no `keepSid` to spare — every session for the
   * account is cleared.
   */
  async resetPassword(userId: string, passwordHash: string): Promise<void> {
    await transaction(async (tx) => {
      await tx.update(users).set({ password: passwordHash }).where(eq(users.id, userId));
      await tx.execute(sql`DELETE FROM session WHERE sess->>'userId' = ${userId}`);
      await tx.delete(pushTokens).where(eq(pushTokens.userId, userId));
      await tx.delete(webPushSubscriptions).where(eq(webPushSubscriptions.userId, userId));
    });
  },

  /**
   * Resolves to the rooms the account is seated in, for `evictUser` once this has committed, or
   * null when there is no such account or it is an administrator's.
   */
  async suspend(userId: string): Promise<string[] | null> {
    return transaction(async (tx) => {
      const suspended = await tx
        .update(users)
        .set({ suspendedAt: new Date(now()) })
        .where(and(eq(users.id, userId), eq(users.isAdmin, false)))
        .returning({ id: users.id });
      if (suspended.length === 0) return null;
      await tx.execute(sql`DELETE FROM session WHERE sess->>'userId' = ${userId}`);
      await tx.delete(pushTokens).where(eq(pushTokens.userId, userId));
      await tx.delete(webPushSubscriptions).where(eq(webPushSubscriptions.userId, userId));
      const seats = await tx.select({ roomId: roomPlayers.roomId }).from(roomPlayers).where(eq(roomPlayers.userId, userId));
      return seats.map((seat) => seat.roomId);
    });
  },

  async restore(userId: string): Promise<void> {
    await db().update(users).set({ suspendedAt: null }).where(eq(users.id, userId));
  },

  /** Over an offensive name: one that says nothing. */
  async resetUsername(userId: string): Promise<User> {
    for (let attempt = 0; ; attempt++) {
      const username = `player_${randomCode(8)}`;
      if (usernameProblem(username)) continue;
      try {
        return await this.renameUser(userId, username);
      } catch (err) {
        if (!(err instanceof UsernameTakenError) || attempt >= 9) throw err;
      }
    }
  },

  /** Who a new player report is mailed to. */
  async adminMailboxes(): Promise<{ id: string; email: string }[]> {
    const rows = await db()
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(and(eq(users.isAdmin, true), isNotNull(users.emailVerifiedAt)));
    return rows.flatMap(({ id, email }) => (email ? [{ id, email }] : []));
  },

  async updateLastSeen(userId: string, at?: Date): Promise<void> {
    await recordLastSeen(userId, at ?? new Date(now()));
  },

  /**
   * A departure whose time is not known: `at` only over a last_seen from before `since`, the
   * account's connect, so one its own disconnect wrote stays. Returns what last_seen now holds.
   */
  async settleLastSeen(userId: string, since: Date, at: Date): Promise<Date | null> {
    return recordLastSeen(userId, at, since);
  },

  async setFigure(userId: string, figure: number): Promise<User> {
    const [user] = await db().update(users).set({ figure }).where(eq(users.id, userId)).returning();
    return user!;
  },

  async setFriendsMayWatch(userId: string, allowed: boolean): Promise<User> {
    const [user] = await db().update(users).set({ friendsMayWatch: allowed }).where(eq(users.id, userId)).returning();
    return user!;
  },

  /**
   * First time only: the answer is "has it ever been offered", so the first date is the true one.
   * True when this was that time.
   */
  async markTutorialSeen(userId: string): Promise<boolean> {
    const { rowCount } = await db()
      .update(users)
      .set({ tutorialSeenAt: new Date(now()) })
      .where(and(eq(users.id, userId), isNull(users.tutorialSeenAt)));
    return rowCount === 1;
  },
};
