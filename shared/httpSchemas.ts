import { z } from "zod";
import { SUPPORTED_LOCALES, type Locale, type TranslationParams } from "./i18n.ts";
import { FIGURE_COUNT } from "./figure.ts";
import { USERNAME_MAX, USERNAME_MIN, usernameProblem, type UsernameProblem } from "./username.ts";
import { passwordProblem, type PasswordProblem } from "./password.ts";
import { PASSWORD_MAX, PASSWORD_MIN } from "./passwordLength.ts";
import { PLAYER_REPORT_DETAILS_MAX, PLAYER_REPORT_REASONS } from "./playerReport.ts";
import { MAILED_CODE_LENGTH, normaliseMailedCode } from "./mailedCode.ts";
import { ROOM_CODE_LENGTH } from "./roomCode.ts";
import { rowId, text } from "./text.ts";
import { isPushEndpoint } from "./pushEndpoint.ts";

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

const USERNAME_REFUSAL = {
  tooShort: { code: "USERNAME_TOO_SHORT", params: { min: USERNAME_MIN } },
  tooLong: { code: "USERNAME_TOO_LONG", params: { max: USERNAME_MAX } },
  invalidChars: { code: "USERNAME_INVALID_CHARS" },
  notAllowed: { code: "USERNAME_NOT_ALLOWED" },
} as const satisfies Record<UsernameProblem, object>;

const PASSWORD_REFUSAL = {
  tooShort: { code: "PASSWORD_TOO_SHORT", params: { min: PASSWORD_MIN } },
  tooLong: { code: "PASSWORD_TOO_LONG", params: { max: PASSWORD_MAX } },
  tooCommon: { code: "PASSWORD_TOO_COMMON" },
  matchesUsername: { code: "PASSWORD_MATCHES_USERNAME" },
} as const satisfies Record<PasswordProblem, object>;

const EMAIL_REFUSAL = { code: "EMAIL_INVALID" } as const;

/**
 * A refusal a schema names itself, which `validate()` (server/http/validate.ts) answers in place
 * of `INVALID_PAYLOAD`, under its field, so the player is told which rule their input broke.
 */
export type SchemaRefusal = {
  code: (
    | (typeof USERNAME_REFUSAL)[UsernameProblem]
    | (typeof PASSWORD_REFUSAL)[PasswordProblem]
    | typeof EMAIL_REFUSAL
  )["code"];
  params?: TranslationParams;
};

/** A check that adds the refusal `refusalOf` finds, if any. */
const refusing = (refusalOf: (value: string) => SchemaRefusal | null) => (value: string, ctx: z.RefinementCtx) => {
  const params = refusalOf(value);
  if (params) ctx.addIssue({ code: "custom", params });
};

const EMAIL = z.email();
// RFC 5321's own limit, checked ahead of the format so no regex reads a pathological value.
const EMAIL_MAX = 254;

export const RegisterSchema = z
  .object({
    username: text().superRefine(
      refusing((name) => {
        const problem = usernameProblem(name);
        return problem && USERNAME_REFUSAL[problem];
      })
    ),
    password: text().superRefine(
      refusing((password) => {
        const problem = passwordProblem(password);
        return problem && PASSWORD_REFUSAL[problem];
      })
    ),
    // #34: required at signup.
    email: text()
      .trim()
      .superRefine(refusing((email) => (email.length <= EMAIL_MAX && EMAIL.safeParse(email).success ? null : EMAIL_REFUSAL))),
    locale: text().max(16).optional(),
  })
  .refine((body) => passwordProblem(body.password, body.username) !== "matchesUsername", {
    path: ["password"],
    params: PASSWORD_REFUSAL.matchesUsername,
  });

/** `code` is the value mailed by replaceEmailVerifyCode — see server/http/authTokens.ts. */
export const VerifyEmailSchema = z.object({
  email: RegisterSchema.shape.email,
  code: text().overwrite(normaliseMailedCode).regex(/^[A-Z0-9]+$/).length(MAILED_CODE_LENGTH),
});

/** The locale is optional; the body is not. */
export const ResendVerificationSchema = z.object({ locale: RegisterSchema.shape.locale });

export const RequestPasswordResetSchema = z.object({
  email: RegisterSchema.shape.email,
  locale: RegisterSchema.shape.locale,
});

/** Setting an address on an account whose claim was cleared (#863) — same shape signup validates. */
export const AddEmailSchema = z.object({
  email: RegisterSchema.shape.email,
  locale: RegisterSchema.shape.locale,
});

/** `code` is the value mailed by replaceAuthCode — see server/http/authTokens.ts. */
export const ResetPasswordSchema = z.object({
  email: RegisterSchema.shape.email,
  code: VerifyEmailSchema.shape.code,
  newPassword: RegisterSchema.shape.password,
});

/**
 * A rename is registration's username rule and nothing else — referenced rather than restated,
 * so the two cannot drift into accepting different names.
 */
export const RenameSchema = z.object({ username: RegisterSchema.shape.username });

export const FigureSchema = z.object({ figure: z.int().min(0).max(FIGURE_COUNT - 1) });

export const FriendsMayWatchSchema = z.object({ allowed: z.boolean() });

// Bounded like a username but not validated like one: a login says whether the
// credentials match, never which half of them was malformed.
export const LoginSchema = z.object({
  username: text().min(1).max(USERNAME_MAX),
  password: text().min(1).max(PASSWORD_MAX),
});

/** `password` is an existing account's, proving it before Apple is linked; `username` names a new one. */
export const AppleSignInSchema = z.object({
  identityToken: text().min(1).max(4096),
  authorizationCode: text().min(1).max(1024).optional(),
  username: RegisterSchema.shape.username.optional(),
  password: LoginSchema.shape.password.optional(),
});

// currentPassword is bounded but not shape-validated, like LoginSchema's
// password above — a wrong current password is refused by the check
// against the stored hash, not by this schema. newPassword takes RegisterSchema's own rule.
export const ChangePasswordSchema = z.object({
  currentPassword: text().min(1).max(PASSWORD_MAX),
  newPassword: RegisterSchema.shape.password,
});

export const AddFriendSchema = z.object({
  username: text().min(1, "Username is required").max(USERNAME_MAX),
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
  // Optional: absent means English (server/http/routes/account.ts).
  locale: z.enum(SUPPORTED_LOCALES as [Locale, ...Locale[]]).optional(),
});

/** A browser subscribing to web push: its `PushSubscription`, flattened. */
export const WebPushSubscriptionSchema = z.object({
  endpoint: text().max(2048).refine(isPushEndpoint, { message: "Not a push service address" }),
  // An uncompressed P-256 point and a 16-byte secret, both base64url.
  p256dh: text().regex(/^[A-Za-z0-9_-]{87}=?$/),
  auth: text().regex(/^[A-Za-z0-9_-]{22}(==)?$/),
  // Optional: absent means English (server/http/routes/account.ts).
  locale: z.enum(SUPPORTED_LOCALES as [Locale, ...Locale[]]).optional(),
});

/** A path segment naming a row: `safeParse`d, so a malformed id is the caller's 400, not a 500. */
export const RouteParam = rowId();

export const RoomCodeParam = text().length(ROOM_CODE_LENGTH);

export const UserSearchQuery = z.object({ username: text().min(1).max(USERNAME_MAX) });

export const AccountExportDownloadQuery = z.object({ token: text().min(1).max(128) });
