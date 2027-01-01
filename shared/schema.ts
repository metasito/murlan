import { sql } from "drizzle-orm";
import { pgTable, pgSequence, text, uuid, varchar, timestamp, date, integer, bigint, boolean, pgEnum, jsonb, index, uniqueIndex, primaryKey } from "drizzle-orm/pg-core";
import { ROOM_CODE_LENGTH } from "./roomCode.ts";
import type { LastMove } from "../lib/game/gameEngine.ts";
import type { PersistedEnvelope, StoredMoveLog } from "./persistedEnvelope.ts";
import type { ReplaySeat } from "../lib/game/replay.ts";
import type { PlayerReportReason } from "./httpSchemas.ts";
import type { UsageName } from "./usage.ts";

/** Time-ordered, so the id discloses when its row was made: never on `users`, `rooms` or `friends`. */
const uuidv7 = sql`uuidv7()`;

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    username: text("username").notNull().unique(),
    // Null: the account signs in with Apple only, until a reset by email sets one.
    password: text("password"),
    appleSub: text("apple_sub").unique(),
    /** Kept to revoke Apple's authorization when the account is deleted. A secret: it never leaves the server. */
    appleRefreshToken: text("apple_refresh_token"),
    friendCode: varchar("friend_code", { length: 6 }).notNull().unique(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    lastSeen: timestamp("last_seen"),
    tutorialSeenAt: timestamp("tutorial_seen_at"),
    /** Which figure the player chose to be drawn as (`shared/figure.ts`); null, the one their name draws. */
    figure: integer("figure"),
    /** Off, no friend is offered this account's match to watch. */
    friendsMayWatch: boolean("friends_may_watch").notNull().default(true),
    // One boolean, not a roles table. If a second admin ever exists, that is
    // when a role earns a column.
    isAdmin: boolean("is_admin").notNull().default(false),
    suspendedAt: timestamp("suspended_at"),
    // Required at signup (#34). Nullable for one live state only: an
    // unverified claim cleared when another account verified the same
    // address first (userStore.markEmailVerified), until add-email sets a
    // new one (docs/adr/0007-account-recovery-email-verification-and-password-reset.md).
    email: text("email"),
    emailVerifiedAt: timestamp("email_verified_at"),
  },
  (t) => [
    uniqueIndex("users_username_lower_uq").on(sql`lower(${t.username})`),
    // Partial, not unconditional (#897): an unverified email is a claim, not
    // a possession, so any number of accounts may hold the same address
    // unverified. Only a verified one is unique — whoever verifies first
    // owns it, and userStore.markEmailVerified clears a later claimant's email
    // rather than colliding with this index.
    uniqueIndex("users_email_verified_lower_uq")
      .on(sql`lower(${t.email})`)
      .where(sql`${t.emailVerifiedAt} is not null`),
    // Non-unique, unconditional: getUserByEmail's `lower(email) = lower($1)`
    // (request-password-reset, register's username/email pre-checks) cannot
    // use the partial index above, which covers verified rows only and this
    // predicate does not imply verified. Without this, that lookup is a
    // seq scan.
    index("users_email_lower_idx").on(sql`lower(${t.email})`),
  ]
);

export const roomStatusEnum = pgEnum("room_status", ["waiting", "in_progress", "finished"]);
export const gameModeEnum = pgEnum("game_mode_type", ["free_for_all", "teams"]);
/**
 * Who may walk in. `public` is what quick-match matches strangers into;
 * `private` is reachable by its code and nothing else. Stored rather than
 * held in memory so a restart cannot make a waiting room unfindable.
 */
export const roomVisibilityEnum = pgEnum("room_visibility", ["public", "private"]);

export const rooms = pgTable(
  "rooms",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    code: varchar("code", { length: ROOM_CODE_LENGTH }).notNull().unique(),
    hostUserId: uuid("host_user_id").references(() => users.id).notNull(),
    status: roomStatusEnum("status").default("waiting").notNull(),
    gameMode: gameModeEnum("game_mode").default("free_for_all").notNull(),
    maxPlayers: integer("max_players").default(4).notNull(),
    visibility: roomVisibilityEnum("visibility").default("private").notNull(),
    // Why the room exists, not what it currently allows: quick-match promises
    // strangers a deal, a room its host opened to strangers does not.
    // `visibility` cannot answer it — `room:setVisibility` rewrites that.
    autoStart: boolean("auto_start").default(false).notNull(),
    // Somebody took a seat by its code, a link or an invite. Never set back: no match dealt here
    // counts for the ladder from then on, whoever is still seated.
    joinedByCode: boolean("joined_by_code").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("rooms_host_user_id_idx").on(t.hostUserId),
    index("rooms_open_idx").on(t.visibility, t.status, t.gameMode, t.maxPlayers),
  ]
);

export const roomPlayers = pgTable(
  "room_players",
  {
    roomId: uuid("room_id").references(() => rooms.id).notNull(),
    userId: uuid("user_id").references(() => users.id).notNull(),
    seatIndex: integer("seat_index").notNull(),
    // The rooms quick match merges moved this seat out of: a device not yet told of a move still names one.
    movedFrom: uuid("moved_from").array(),
  },
  (t) => [
    // One row per user per room, and one user per seat: makes rejoin inserts
    // idempotent and makes simultaneous joins collide instead of sharing a seat.
    primaryKey({ columns: [t.roomId, t.userId] }),
    index("room_players_user_id_idx").on(t.userId),
    uniqueIndex("room_players_room_seat_uq").on(t.roomId, t.seatIndex),
  ]
);

export const friendStatusEnum = pgEnum("friend_status", ["pending", "accepted"]);

export const friends = pgTable(
  "friends",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id").references(() => users.id).notNull(),
    friendUserId: uuid("friend_user_id").references(() => users.id).notNull(),
    status: friendStatusEnum("status").default("pending").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("friends_user_id_idx").on(t.userId),
    index("friends_friend_user_id_idx").on(t.friendUserId),
    // An accepted friendship is two rows, one per direction, so this one is
    // per-direction: symmetric here would forbid the second half of every
    // friendship. It is what stops two accepts racing into a duplicate.
    uniqueIndex("friends_accepted_uq")
      .on(t.userId, t.friendUserId)
      .where(sql`${t.status} = 'accepted'`),
    // A request is one row, and who asked whom does not create a second one:
    // symmetric, so a repeated A→B and a crossed A→B / B→A are both a
    // duplicate of the pending row already there.
    uniqueIndex("friends_pending_pair_uq")
      .on(sql`least(${t.userId}, ${t.friendUserId})`, sql`greatest(${t.userId}, ${t.friendUserId})`)
      .where(sql`${t.status} = 'pending'`),
  ]
);

/**
 * Who has been asked to join which room.
 *
 * The cascades are deliberate, and a departure from the tables above: an
 * invite is meaningless without its room or either of its users, so the
 * database is what knows that rather than every call site that deletes one.
 * There is no `expires_at` — a clock would be a second source of truth that
 * can disagree with the room, and a room that can no longer be joined already
 * says so in `rooms.status`.
 */
export const gameInvites = pgTable(
  "game_invites",
  {
    id: uuid("id").primaryKey().default(uuidv7),
    roomId: uuid("room_id")
      .references(() => rooms.id, { onDelete: "cascade" })
      .notNull(),
    inviterId: uuid("inviter_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    inviteeId: uuid("invitee_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    // "What have I been invited to" is the only read, and it runs on every
    // app open and every reconnect.
    index("game_invites_invitee_id_idx").on(t.inviteeId),
    index("game_invites_inviter_id_idx").on(t.inviterId),
    // Re-inviting the same person to the same room is one invite, so an
    // impatient host and a retried emit are the same event to the database.
    uniqueIndex("game_invites_room_invitee_uq").on(t.roomId, t.inviteeId),
  ]
);

// One live table. Everything about it rides the versioned `game_state`
// envelope — see `PersistedEnvelope` in shared/persistedEnvelope.ts.
export const activeGames = pgTable("active_games", {
  roomId:     uuid("room_id").primaryKey(),
  gameState:  jsonb("game_state").$type<PersistedEnvelope>().notNull(),
  updatedAt:  timestamp("updated_at").defaultNow().notNull(),
  // Which claim owns the row; see `server/game/gameOwnership.ts` `enterTable`.
  ownerEpoch: bigint("owner_epoch", { mode: "number" }).notNull().default(0),
});

/** A row with no unapplied round: one with any is never deleted, as its results exist nowhere else. */
export const activeGameSettled = sql`coalesce(${activeGames.gameState}->'pendingResults', '[]'::jsonb) = '[]'::jsonb`;

// Every claim's epoch, so none is ever handed out twice: not after a row is deleted and made
// again, and not to two claims of a room that has no row.
export const ownerEpochs = pgSequence("active_games_owner_epoch_seq");

export const userStats = pgTable("user_stats", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  roundsPlayed: integer("rounds_played").notNull().default(0),
  roundsWon: integer("rounds_won").notNull().default(0),
  matchesWon: integer("matches_won").notNull().default(0),
  currentStreak: integer("current_streak").notNull().default(0),
  bestStreak: integer("best_streak").notNull().default(0),
  bombsPlayed: integer("bombs_played").notNull().default(0),
});

export const roundHistory = pgTable("round_history", {
  id: uuid("id").primaryKey().default(uuidv7),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  finishedAt: timestamp("finished_at").defaultNow().notNull(),
  gameMode: text("game_mode").notNull(),
  placement: integer("placement").notNull(),
  playerCount: integer("player_count").notNull(),
  points: integer("points").notNull(),
  opponents: jsonb("opponents").notNull().default([]),
  /**
   * How this match moved the seat's ladder rating, or null where it moved
   * nothing: an offline match, a teams match, a table that earned no rating.
   * Null rather than 0 on
   * purpose — 0 is a rated match that happened to move nobody, and a reader
   * cannot tell the two apart if they share a value.
   *
   * Kept here rather than derived later because it cannot be: `user_ratings`
   * holds only the current rating, and `ratingDeltas()` needs every seat's
   * rating and match count as they were *before* the match. Once the match is
   * written those inputs are gone.
   */
  ratingDelta: integer("rating_delta"),
  /**
   * This row is the seat the player walked out on, scored as an abandonment
   * (`GameResult.abandoned`, lib/achievements.ts) rather than played to its
   * placement — docs/product/GAME-RULES.md § Decisions "Abandoning a round". Defaulted rather than
   * nullable: `false` says not-abandoned outright instead of leaving it to a reader's `?? false`.
   * The matchmaking cooldown (docs/product/DISCONNECT-POLICY.md §6.12) counts
   * these directly rather than needing a table of its own.
   */
  abandoned: boolean("abandoned").notNull().default(false),
}, (t) => [
  index("round_history_user_idx").on(t.userId, t.finishedAt),
  // The admin page's windows over every player. Rows arrive in `finished_at` order, which is
  // what a BRIN index needs, at a fraction of a b-tree's size on a table this hot.
  index("round_history_finished_idx").using("brin", t.finishedAt),
  // Account deletion finds the departing id in other players' rows, which no foreign key reaches.
  index("round_history_opponents_idx").using("gin", t.opponents.op("jsonb_path_ops")),
]);

/**
 * What a client crash looked like, kept for CLIENT_ERROR_RETENTION_DAYS so the
 * owner can read it on /admin rather than only in the server's log stream.
 *
 * `userId` is nullable: a crash early enough in a session may not have one, and
 * losing the report would be worse than losing the attribution.
 */
export const clientErrors = pgTable("client_errors", {
  id: uuid("id").primaryKey().default(uuidv7),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  occurredAt: timestamp("occurred_at").defaultNow().notNull(),
  appVersion: text("app_version"),
  platform: text("platform"),
  screen: text("screen"),
  message: text("message").notNull(),
  stack: text("stack"),
  context: jsonb("context").notNull().default({}),
  // Computed server-side in recordClientError on every row, never accepted
  // from the client.
  fingerprint: text("fingerprint").notNull(),
}, (t) => [
  index("client_errors_occurred_idx").on(t.occurredAt),
  index("client_errors_user_id_idx").on(t.userId),
]);

/**
 * How many times a step was taken each UTC day, and by how many different players
 * (`server/shared/usage.ts`). Counts only: nothing here names or could name an account.
 */
export const usageDaily = pgTable("usage_daily", {
  day: date("day").notNull(),
  name: text("name").$type<UsageName>().notNull(),
  count: integer("count").notNull(),
  players: integer("players").notNull(),
}, (t) => [primaryKey({ columns: [t.day, t.name] })]);

/** Server log lines at `error` or above, one row per cause (`server/http/serverErrors.ts`). Names no account: `errorGroupUsers` does. */
export const errorGroups = pgTable("error_groups", {
  fingerprint: text("fingerprint").primaryKey(),
  message: text("message").notNull(),
  cause: text("cause").notNull(),
  location: text("location").notNull(),
  count: integer("count").notNull(),
  /** Of `count`, those on the UTC day of `last_seen`. */
  dayCount: integer("day_count").notNull(),
  firstSeen: timestamp("first_seen").notNull(),
  lastSeen: timestamp("last_seen").notNull(),
  /** The latest line of the group, redacted. */
  sample: text("sample").notNull(),
});

/** Which accounts a cause hit. Apart from `error_groups`, so that deleting an account takes its name off an error and leaves the error. */
export const errorGroupUsers = pgTable("error_group_users", {
  fingerprint: text("fingerprint").notNull(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  count: integer("count").notNull(),
  lastSeen: timestamp("last_seen").notNull(),
}, (t) => [primaryKey({ columns: [t.fingerprint, t.userId] }), index("error_group_users_user_id_idx").on(t.userId)]);

/** One row: the last email telling administrators what is failing (`server/http/problemMail.ts`). Names no account. */
export const problemMail = pgTable("problem_mail", {
  id: integer("id").primaryKey().default(1),
  /** When an instance last set out to send one, whether or not it went. */
  triedAt: timestamp("tried_at").notNull(),
  /** What the last one that went out covered, up to here. */
  coveredTo: timestamp("covered_to").notNull(),
  /** What was mailed as rising, as `<UTC day> <error fingerprint or "crashes">`. */
  told: text("told").array().notNull().default([]),
});

/**
 * What a player says is wrong, in their own words, plus the context they would
 * otherwise have to be asked for. Kept for BUG_REPORT_RETENTION_DAYS.
 *
 * `userId` is not nullable, unlike `client_errors`: the endpoint is
 * authenticated, so a report always has an author, and an anonymous one would
 * be an abuse surface rather than a lost attribution.
 *
 * There is deliberately no game state and no attached crash here. Both were
 * specified and both wait on a privacy policy, because a table's game state
 * carries other players' usernames — everything this table holds is the
 * reporter's own.
 */
export const bugReports = pgTable("bug_reports", {
  id: uuid("id").primaryKey().default(uuidv7),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  description: text("description").notNull(),
  screen: text("screen"),
  appVersion: text("app_version"),
  platform: text("platform"),
  locale: text("locale"),
  resolved: boolean("resolved").notNull().default(false),
}, (t) => [
  index("bug_reports_created_idx").on(t.createdAt),
  index("bug_reports_user_id_idx").on(t.userId),
]);

/**
 * Who has blocked whom. A block stands either way: neither player finds the other in search or
 * can send them a friend request (`server/socket/friendships.ts`), quick match never seats them
 * at one table (`server/store/roomStore.ts` `claimRoomSeat`), and making one ends the friendship
 * between them.
 */
export const userBlocks = pgTable("user_blocks", {
  blockerId: uuid("blocker_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  blockedId: uuid("blocked_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.blockerId, t.blockedId] }),
  index("user_blocks_blocked_id_idx").on(t.blockedId),
]);

/** One player reporting another, kept for PLAYER_REPORT_RETENTION_DAYS (server/store/playerReports.ts). */
export const playerReports = pgTable("player_reports", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  reporterId: uuid("reporter_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  // Null once the reported account is deleted: the report is still evidence until its retention ends.
  reportedId: uuid("reported_id").references(() => users.id, { onDelete: "set null" }),
  // The name as it read when reported: a rename or a deletion would otherwise erase what an
  // offensive-username report was about.
  reportedUsername: text("reported_username").notNull(),
  reason: text("reason").$type<PlayerReportReason>().notNull(),
  details: text("details"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  // When the administrators' email about it went out; null when none did.
  mailedAt: timestamp("mailed_at"),
}, (t) => [
  index("player_reports_created_idx").on(t.createdAt),
  index("player_reports_reporter_id_idx").on(t.reporterId),
  index("player_reports_reported_id_idx").on(t.reportedId),
]);

export const userAchievements = pgTable("user_achievements", {
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  achievementId: text("achievement_id").notNull(),
  unlockedAt: timestamp("unlocked_at").defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.achievementId] })]);

// One finished round, replayable by anyone who sat at it. Its own table rather
// than a column on round_history: a write to a missing table fails alone, and a
// replay belongs to the table rather than to any one player's history row.
export const roundReplays = pgTable("round_replays", {
  id: uuid("id").primaryKey().default(uuidv7),
  finishedAt: timestamp("finished_at").defaultNow().notNull(),
  gameMode: text("game_mode").notNull(),
  seats: jsonb("seats").$type<ReplaySeat[]>().notNull(),
  moves: jsonb("moves").$type<StoredMoveLog>().notNull(),
  opening: jsonb("opening").$type<LastMove>(),
  /** Engine player ids, best first. */
  finishingOrder: jsonb("finishing_order").$type<string[]>().notNull().default([]),
}, (t) => [
  index("round_replays_finished_idx").on(t.finishedAt),
  // Every read of this table filters on `seats @> '[{"userId": "<uid>"}]'`, and account deletion on
  // `vacatedBy` too. Containment is not a btree predicate — only a GIN index can answer it.
  index("round_replays_seats_idx").using("gin", t.seats.op("jsonb_path_ops")),
]);

// One row per player per season. `season` is part of the key rather than a
// value that gets overwritten, so a reset is a new row and the previous
// season stays readable.
export const userRatings = pgTable("user_ratings", {
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  season: text("season").notNull(),
  rating: integer("rating").notNull(),
  rounds: integer("rounds").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.season] }),
  index("user_ratings_season_idx").on(t.season, t.rating),
]);

/**
 * One row per device a player has granted notification permission on.
 *
 * Keyed by the token itself, not a surrogate id: Expo's token is globally
 * unique, and a device re-registering must overwrite its row rather than
 * accumulate a second one, which an upsert on the natural key does in one
 * statement. `userId` is a plain column so a device changing hands reassigns
 * rather than duplicates.
 */
export const pushTokens = pgTable("push_tokens", {
  token: text("token").primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  platform: text("platform").notNull(),
  /**
   * The language this device reads. A push is rendered by the OS with no
   * client in the loop, so it is the only chance the recipient's language has
   * to be consulted.
   */
  locale: text("locale").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("push_tokens_user_id_idx").on(t.userId),
]);

/**
 * One row per browser subscribed to web push, keyed on the address its push service gave it, so a
 * browser subscribing again, or changing hands, overwrites its row as a `push_tokens` one does.
 * `p256dh` and `auth` are what a payload is encrypted to.
 */
export const webPushSubscriptions = pgTable("web_push_subscriptions", {
  endpoint: text("endpoint").primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  locale: text("locale").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("web_push_subscriptions_user_id_idx").on(t.userId),
]);

/**
 * Accounts deleted lately, so that restoring a dump taken before a deletion deletes them again
 * (scripts/database/restore-verify.mjs). No reference to `users`: the row outlives the account.
 */
export const accountDeletions = pgTable("account_deletions", {
  userId: uuid("user_id").primaryKey(),
  deletedAt: timestamp("deleted_at").defaultNow().notNull(),
}, (t) => [
  index("account_deletions_deleted_idx").on(t.deletedAt),
]);

/** Redeemed socket-ticket nonces: a ticket is single-use across every instance. */
export const socketTicketNonces = pgTable("socket_ticket_nonces", {
  nonce: text("nonce").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
}, (t) => [
  index("socket_ticket_nonces_expires_idx").on(t.expiresAt),
]);

/**
 * A single-use credential — one shape for email verification and password
 * reset, per
 * docs/adr/0007-account-recovery-email-verification-and-password-reset.md, Box 2,
 * and for the account export's download link.
 * `account_export` and `admin_entry` mint a `randomBytes(32)` link token; `email_verify` (#925) and
 * `password_reset` mint a short code (`shared/mailedCode.ts`) — see server/http/authTokens.ts for how each is
 * hashed and redeemed. Neither raw value is ever persisted, only its
 * SHA-256 hash.
 *
 * Read by three plain HTTP routes only (verify-email, reset-password, the
 * export download) — never by the socket handshake in server/socket/ticket.ts,
 * which this shape is deliberately not reused from.
 *
 * Expired rows are swept on a schedule (server/game/retention.ts), not on the
 * write or redemption path — see that module for why.
 */
export const authTokens = pgTable(
  "auth_tokens",
  {
    id: uuid("id").primaryKey().default(uuidv7),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    purpose: text("purpose").$type<"email_verify" | "password_reset" | "account_export" | "admin_entry">().notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    // The only key redemption looks a row up by; unique is what keeps
    // `RETURNING user_id` a single row rather than a set.
    uniqueIndex("auth_tokens_token_hash_uq").on(t.tokenHash),
    index("auth_tokens_user_id_idx").on(t.userId, t.purpose),
    index("auth_tokens_expires_idx").on(t.expiresAt),
  ]
);

// The columns a signup supplies; every other column is defaulted or set
// by the store. `$inferInsert` already carries each one's optionality, so email
// stays optional here the way the column is.
export type InsertUser = Pick<typeof users.$inferInsert, "username" | "password" | "email" | "emailVerifiedAt" | "appleSub">;
export type User = typeof users.$inferSelect;
export type Room = typeof rooms.$inferSelect;
export type RoomVisibility = (typeof roomVisibilityEnum.enumValues)[number];
export type RoomPlayer = typeof roomPlayers.$inferSelect;
export type Friend = typeof friends.$inferSelect;
export type UserStats = typeof userStats.$inferSelect;
export type RoundHistory = typeof roundHistory.$inferSelect;
export type PushToken = typeof pushTokens.$inferSelect;
export type AuthToken = typeof authTokens.$inferSelect;
export type AuthTokenPurpose = AuthToken["purpose"];
