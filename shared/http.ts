// The HTTP contract, the twin of shared/protocol.ts: every player route, the shape
// it answers as JSON delivers it — not shared/schema.ts's row types, because a
// `Date` column arrives here as an ISO string — and the schemas its input passes.
import type { z } from "zod";
import type { RouteParameters } from "express-serve-static-core";
import type { GameMode } from "../lib/game/gameEngine.ts";
import type { ReplayDto, ReplaySummary } from "../lib/game/replay.ts";
import type { ServerPayload } from "./protocol.ts";
import * as S from "./httpSchemas.ts";

/** A refusal about what was typed: the first refused field's own, with each one by its request-body key. */
export type FieldRefusals = ServerPayload & { fields?: Record<string, ServerPayload> };

export interface UserStatsDto {
  userId: string;
  roundsPlayed: number;
  roundsWon: number;
  matchesWon: number;
  currentStreak: number;
  bestStreak: number;
  dailyStreak: number;
  bombsPlayed: number;
}

export interface RatingDto {
  season: string;
  rating: number;
  rounds: number;
  /** True until the record is long enough to list publicly. */
  provisional: boolean;
}

export interface LeaderboardEntryDto {
  rank: number;
  userId: string;
  username: string;
  figure: number | null;
  rating: number;
  rounds: number;
}

export interface AchievementStatusDto {
  id: string;
  nameKey: string;
  descKey: string;
  unlocked: boolean;
  unlockedAt: string | null;
}

export interface FriendInfo {
  id: string;
  username: string;
  figure: number | null;
  lastSeen: string | null;
  /** Whether any of their devices or browsers can be pushed to; only `GET friends` answers it, and only as a yes or no. */
  notifiable?: boolean;
  /** The room code of the match they are in, where the reader may watch it; only `GET friends` answers it. */
  watchCode?: string;
}

/** The recent free-for-all rounds two friends played at one table: `won` is where the reader placed better. */
export interface FriendRecordDto {
  won: number;
  lost: number;
}

/** One pending friend request, as `/api/friends/requests` and `/api/friends/sent` serve it. */
export interface FriendRequestInfo {
  id: string;
  /** The account at the far end, which a block or report names. */
  userId: string;
  username: string;
  figure: number | null;
  createdAt: string;
}

/**
 * The friend events, whose rows are the ones the fetch would have returned.
 *
 * A client that receives one can seat it in the cache on the frame the banner
 * goes up, instead of waiting out the round trip an invalidation only starts.
 * Both rows are optional: the account at the far end may be gone by the time
 * the announcement is built, and the banner still has to work without one.
 */
export interface FriendRequestIncoming {
  from: string;
  request?: FriendRequestInfo;
}

export interface FriendRequestAccepted {
  by: string;
  friend?: FriendInfo;
}

/** One of the other seats at a round the reader played. */
export interface HistoryParticipantDto {
  /**
   * Null where nothing stored can name the seat: a bot at a round whose replay
   * has expired, or an account deleted since. The two are different sentences
   * to a reader, which is what `bot` is for — the server picks neither,
   * because it does not know the reader's language.
   */
  name: string | null;
  /** Never of a bot: it may have a person's name. */
  figure?: number | null;
  bot: boolean;
  /** The account a report or block reaches: null for a bot and for an account deleted since. */
  userId: string | null;
}

export interface RoundHistoryDto {
  id: string;
  userId: string;
  finishedAt: string;
  gameMode: GameMode;
  placement: number;
  playerCount: number;
  points: number;
  opponents: unknown[];
  participants: HistoryParticipantDto[];
  replayId: string | null;
  /** Null for a round the ladder did not rate — never 0, which is a rated round that moved nobody. */
  ratingDelta: number | null;
  /** True when this seat left before the round finished — docs/product/GAME-RULES.md § Decisions. */
  abandoned: boolean;
}

/** Everything a signed-in client is told about itself; register, login and /me cannot answer it differently. */
export interface SessionUserDto {
  id: string;
  username: string;
  /** The figure they chose to be drawn as; null, the one their name draws. Beside every name the server sends of an account. */
  figure: number | null;
  tutorialSeenAt: string | null;
  friendsMayWatch: boolean;
  email: string | null;
  emailVerified: boolean;
  /** False for an account that has only ever signed in with Apple. */
  hasPassword: boolean;
}

export interface GameInviteDto {
  id: string;
  roomCode: string;
  fromUsername: string;
  figure: number | null;
  createdAt: string;
}

export interface UserSearchHit {
  id: string;
  username: string;
  figure: number | null;
}

/** One player the viewer has blocked, as `/api/blocks` serves it. */
export interface BlockedPlayer {
  id: string;
  username: string;
  /** Absent on one blocked just now, until the list is read again. */
  figure?: number | null;
}

export interface SocketTicketDto {
  ticket: string;
  expiresAt: number;
}

export interface FriendRequestSent {
  ok: true;
  username: string;
}

export type Ok = { ok: true };

/** What a browser subscribes to web push with; null while the server has no keys, or no service worker to receive. */
export interface WebPushKeyDto {
  publicKey: string | null;
}

/** Every row that names the caller, by table name — server/http/exportAccount.ts decides the sections. */
export interface AccountExportDto {
  exportedAt: string;
  tables: Record<string, Record<string, unknown>[]>;
}

/** Relative to the API host; the token in it opens the export once, without a session. */
export interface AccountExportLinkDto {
  path: string;
}

/** Every body built by server/shared/payload.ts — a refusal, or a 2xx notice — plus validate()'s field errors. */
export interface ErrorBody {
  code: string;
  message: string;
  params?: Record<string, string | number>;
  details?: Record<string, string[] | undefined>;
}

declare const res: unique symbol;

export interface Endpoint<
  Res,
  Body extends z.ZodType | undefined = undefined,
  Query extends z.ZodType | undefined = undefined,
> {
  readonly body?: Body;
  readonly query?: Query;
  readonly [res]?: Res;
}

const ep =
  <Res>() =>
  <B extends z.ZodType | undefined = undefined, Q extends z.ZodType | undefined = undefined>(
    parts: { body?: B; query?: Q } = {}
  ): Endpoint<Res, B, Q> =>
    parts;

/**
 * The player API, keyed `"METHOD /path"`: server/http/mount.ts mounts each key and nothing else
 * under /api. Admin routes are deliberately absent — this table reaches the client's types, and
 * /admin is not to be named there.
 */
export const HTTP = {
  "POST /api/auth/register": ep<ErrorBody>()({ body: S.RegisterSchema }),
  "POST /api/auth/login": ep<SessionUserDto>()({ body: S.LoginSchema }),
  "POST /api/auth/apple": ep<SessionUserDto>()({ body: S.AppleSignInSchema }),
  "POST /api/auth/logout": ep<Ok>()(),
  "POST /api/push/token": ep<Ok>()({ body: S.PushTokenSchema }),
  "GET /api/push/web": ep<WebPushKeyDto>()(),
  "POST /api/push/web": ep<Ok>()({ body: S.WebPushSubscriptionSchema }),
  "GET /api/auth/me": ep<SessionUserDto>()(),
  "POST /api/auth/change-password": ep<Ok>()({ body: S.ChangePasswordSchema }),
  "POST /api/auth/add-email": ep<SessionUserDto>()({ body: S.AddEmailSchema }),
  "POST /api/auth/verify-email": ep<Ok>()({ body: S.VerifyEmailSchema }),
  "POST /api/auth/resend-verification": ep<Ok>()({ body: S.ResendVerificationSchema }),
  "POST /api/auth/request-password-reset": ep<Ok>()({ body: S.RequestPasswordResetSchema }),
  "POST /api/auth/reset-password": ep<Ok>()({ body: S.ResetPasswordSchema }),
  "POST /api/auth/socket-ticket": ep<SocketTicketDto>()(),
  "PATCH /api/users/me": ep<SessionUserDto>()({ body: S.RenameSchema }),
  "POST /api/users/me/tutorial-seen": ep<Ok>()(),
  "POST /api/users/me/figure": ep<SessionUserDto>()({ body: S.FigureSchema }),
  "POST /api/users/me/friends-may-watch": ep<SessionUserDto>()({ body: S.FriendsMayWatchSchema }),
  "DELETE /api/users/me": ep<ErrorBody>()(),
  "GET /api/users/me/export": ep<AccountExportDto>()(),
  "POST /api/users/me/export/link": ep<AccountExportLinkDto>()(),
  "GET /api/users/me/export/download": ep<AccountExportDto>()({ query: S.AccountExportDownloadQuery }),
  "GET /api/friends": ep<FriendInfo[]>()(),
  "GET /api/friends/:friendUserId/record": ep<FriendRecordDto>()(),
  "GET /api/friends/requests": ep<FriendRequestInfo[]>()(),
  "GET /api/friends/invites": ep<GameInviteDto[]>()(),
  "DELETE /api/friends/invites/:roomCode": ep<Ok>()(),
  "GET /api/users/search": ep<UserSearchHit>()({ query: S.UserSearchQuery }),
  "GET /api/friends/sent": ep<FriendRequestInfo[]>()(),
  "POST /api/friends/add": ep<FriendRequestSent>()({ body: S.AddFriendSchema }),
  "DELETE /api/friends/requests/:id": ep<Ok>()(),
  "POST /api/friends/accept/:id": ep<Ok>()(),
  "POST /api/friends/decline/:id": ep<Ok>()(),
  "DELETE /api/friends/:friendUserId": ep<Ok>()(),
  "GET /api/blocks": ep<BlockedPlayer[]>()(),
  "POST /api/blocks/:userId": ep<Ok>()(),
  "DELETE /api/blocks/:userId": ep<Ok>()(),
  "POST /api/player-reports/:userId": ep<Ok>()({ body: S.PlayerReportSchema }),
  "GET /api/stats/me": ep<UserStatsDto>()(),
  "GET /api/stats/history": ep<RoundHistoryDto[]>()(),
  "GET /api/stats/achievements": ep<AchievementStatusDto[]>()(),
  "GET /api/ratings/me": ep<RatingDto>()(),
  "GET /api/ratings/leaderboard": ep<LeaderboardEntryDto[]>()(),
  "GET /api/ratings/leaderboard/friends": ep<LeaderboardEntryDto[]>()(),
  "GET /api/replays": ep<ReplaySummary[]>()(),
  "GET /api/replays/:id": ep<ReplayDto>()(),
  "POST /api/client-errors": ep<void>()({ body: S.ClientErrorSchema }),
  "POST /api/bug-reports": ep<Ok>()({ body: S.BugReportSchema }),
} as const;

export type Route = keyof typeof HTTP;
export type ResOf<K extends Route> = NonNullable<(typeof HTTP)[K][typeof res]>;
type BodySchema<K extends Route> = (typeof HTTP)[K] extends Endpoint<unknown, infer B, z.ZodType | undefined> ? B : never;
type QuerySchema<K extends Route> = (typeof HTTP)[K] extends Endpoint<unknown, z.ZodType | undefined, infer Q> ? Q : never;
export type BodyOf<K extends Route> = BodySchema<K> extends z.ZodType ? z.input<BodySchema<K>> : undefined;
export type QueryOf<K extends Route> = QuerySchema<K> extends z.ZodType ? z.input<QuerySchema<K>> : undefined;
/** What the server holds once validate()/validateQuery() have run. */
export type ParsedBodyOf<K extends Route> = BodySchema<K> extends z.ZodType ? z.output<BodySchema<K>> : undefined;
export type ParsedQueryOf<K extends Route> = QuerySchema<K> extends z.ZodType ? z.output<QuerySchema<K>> : undefined;
export type PathOf<K extends Route> = K extends `${string} ${infer P}` ? P : never;
export type ParamsOf<K extends Route> = RouteParameters<PathOf<K>>;
/**
 * What a server value may be before JSON.stringify: a Date wherever the DTO says string. Loose
 * on purpose — a Date is accepted for any string field, which catches renames, missing fields and
 * wrong primitives but not "a Date in a non-date string", and none exists.
 */
export type Sendable<T> = T extends string
  ? string | Date
  : T extends (infer U)[]
    ? Sendable<U>[]
    : T extends object
      ? { [P in keyof T]: Sendable<T[P]> }
      : T;
