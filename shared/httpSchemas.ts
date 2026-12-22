import { z } from "zod";
import { SUPPORTED_LOCALES, type Locale } from "./i18n.ts";
import { USERNAME_MAX, USERNAME_MIN, USERNAME_PATTERN, isOffensiveUsername } from "./username.ts";
import { PASSWORD_MIN, passwordProblem } from "./password.ts";
import { PLAYER_REPORT_DETAILS_MAX, PLAYER_REPORT_REASONS } from "./playerReport.ts";
import { text } from "./text.ts";

/**
 * Caps, in characters, on a bug report — enforced by `BugReportSchema` below rather than by the
 * field's `maxLength`: a client is not the thing to trust with the size of what it sends.
 */
export const BUG_REPORT_LIMITS = {
  description: 2000,
  screen: 200,
  appVersion: 50,
  platform: 50,
  locale: 20,
} as const;

/**
 * A refusal a schema names itself, which `validate()` (server/http/validate.ts) answers in place
 * of `INVALID_PAYLOAD` so the player is told which rule their input broke.
 */
export type SchemaRefusal = "USERNAME_NOT_ALLOWED" | "PASSWORD_TOO_COMMON" | "PASSWORD_MATCHES_USERNAME";

const refusal = (code: SchemaRefusal) => ({ params: { code } });

export const RegisterSchema = z
  .object({
    username: text()
      .min(USERNAME_MIN)
      .max(USERNAME_MAX)
      .regex(USERNAME_PATTERN, { message: "Letters, numbers and underscores only" })
      .refine((name) => !isOffensiveUsername(name), refusal("USERNAME_NOT_ALLOWED")),
    // OWASP ASVS 5.0 V6.2.1. The ceiling bounds what one hash reads.
    password: text()
      .min(PASSWORD_MIN)
      .max(100)
      .refine((password) => passwordProblem(password) !== "tooCommon", refusal("PASSWORD_TOO_COMMON")),
    // #34: required at signup. Bounded to RFC 5321's own limit, ahead of the
    // format check, so a pathological value is rejected on size before regex
    // backtracking ever sees it.
    email: text().trim().min(3).max(254).pipe(z.email()),
    locale: text().max(16).optional(),
  })
  .refine((body) => passwordProblem(body.password, body.username) !== "matchesUsername", {
    path: ["password"],
    ...refusal("PASSWORD_MATCHES_USERNAME"),
  });

/** `code` is the 6-digit value mailed by replaceEmailVerifyCode — see server/http/authTokens.ts. */
export const VerifyEmailSchema = z.object({
  email: RegisterSchema.shape.email,
  code: text().regex(/^\d{6}$/, "6 digits"),
});

/** Optional as a whole: a client older than the locale sends no body at all. */
export const ResendVerificationSchema = z.object({ locale: RegisterSchema.shape.locale }).optional();

export const RequestPasswordResetSchema = z.object({
  email: RegisterSchema.shape.email,
  locale: RegisterSchema.shape.locale,
});

/** The existing-account migration nudge (#863) — same shape signup validates. */
export const AddEmailSchema = z.object({
  email: RegisterSchema.shape.email,
  locale: RegisterSchema.shape.locale,
});

/** `token` is a `randomBytes(32)` base64url value — see server/http/authTokens.ts. */
export const ResetPasswordSchema = z.object({
  token: text().min(1).max(128),
  newPassword: RegisterSchema.shape.password,
});

/**
 * A rename is registration's username rule and nothing else — referenced rather than restated,
 * so the two cannot drift into accepting different names.
 */
export const RenameSchema = z.object({ username: RegisterSchema.shape.username });

// Bounded like a username but not validated like one: a login says whether the
// credentials match, never which half of them was malformed.
export const LoginSchema = z.object({
  username: text().min(1).max(USERNAME_MAX),
  password: text().min(1).max(100),
});

// currentPassword is bounded but not shape-validated, like LoginSchema's
// password above — a wrong current password is refused by the check
// against the stored hash, not by this schema. newPassword takes RegisterSchema's own rule.
export const ChangePasswordSchema = z.object({
  currentPassword: text().min(1).max(100),
  newPassword: RegisterSchema.shape.password,
});

export const AddFriendSchema = z.object({
  username: text().min(1, "Username is required"),
});

export { PLAYER_REPORT_DETAILS_MAX, PLAYER_REPORT_REASONS, type PlayerReportReason } from "./playerReport.ts";

/** One player reporting another: a fixed reason, and in their own words only if they choose. */
export const PlayerReportSchema = z.object({
  reason: z.enum(PLAYER_REPORT_REASONS),
  details: text().trim().max(PLAYER_REPORT_DETAILS_MAX).optional(),
});

/**
 * A crash reported by the client's error boundary.
 *
 * Every field is bounded. A stack trace has no natural size limit, and this is
 * the one endpoint that accepts attacker-controlled text straight into the log
 * — an unbounded field here is a way to fill the disk, not a diagnostic.
 *
 * Bare strings, not `text()`: a crash holding a NUL is still worth having, and
 * `telemetryText` (server/shared/telemetryBatch.ts) strips it before the write.
 */
export const ClientErrorSchema = z.object({
  message: z.string().min(1).max(500),
  stack: z.string().max(4000).optional(),
  componentStack: z.string().max(4000).optional(),
  screen: z.string().max(120).optional(),
  platform: z.enum(["ios", "android", "web"]).optional(),
  appVersion: z.string().max(40).optional(),
});

/**
 * A player saying something is wrong, in their own words.
 *
 * Bounded here rather than by the field's own `maxLength`: a client is not the
 * thing to trust with the size of what it sends, and this is an authenticated
 * endpoint accepting arbitrary text. `BUG_REPORT_LIMITS` is the one place the
 * numbers live, so the route, the column and the test cannot disagree.
 */
export const BugReportSchema = z.object({
  description: text().trim().min(1).max(BUG_REPORT_LIMITS.description),
  screen: text().max(BUG_REPORT_LIMITS.screen).optional(),
  appVersion: text().max(BUG_REPORT_LIMITS.appVersion).optional(),
  platform: z.enum(["ios", "android", "web"]).optional(),
  locale: z.enum(SUPPORTED_LOCALES as [Locale, ...Locale[]]).optional(),
});

/**
 * A device registering for notifications.
 *
 * Expo's tokens are `ExponentPushToken[…]` or `ExpoPushToken[…]`; the shape is
 * checked here so a malformed one never reaches the push service, where it
 * would be one rejected ticket among the real ones.
 */
export const PushTokenSchema = z.object({
  token: text().min(1).max(200).regex(/^Expo(nent)?PushToken\[[^\]]+\]$/, {
    message: "Invalid push token",
  }),
  platform: z.enum(["ios", "android"]),
  // Optional: the DELETE sends no locale, and neither does a client older than
  // this field. Absent means English (server/http/routes/account.ts).
  locale: z.enum(SUPPORTED_LOCALES as [Locale, ...Locale[]]).optional(),
});

/** A path segment naming a row: `safeParse`d, so a malformed id is the caller's 400, not a 500. */
export const RouteParam = text().min(1).max(64);

export const RoomCodeParam = text().length(6);

export const UserSearchQuery = z.object({ username: text().min(1).max(USERNAME_MAX) });

export const AccountExportDownloadQuery = z.object({ token: text().min(1).max(128) });
