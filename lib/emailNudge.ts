/**
 * #863: the non-blocking add-email nudge shown to an account with no
 * address on its row — `email IS NULL`, the state a cleared unverified
 * claim leaves (shared/schema.ts)
 * (docs/adr/0007-account-recovery-email-verification-and-password-reset.md, Box 1).
 * A pure predicate so components/screens/ProfileScreen.tsx's card visibility is testable with
 * `node --test`, without rendering React.
 */
export function shouldShowAddEmailCard(user: { email?: string | null }): boolean {
  // Absent, not just null: AuthContext hydrates from an AsyncStorage entry
  // that may predate the field, and unknown reads as no address here.
  return !user.email;
}

/**
 * #893: the state a player returns to the app in, having read the
 * verification mail on another device — an address is on the row, but
 * nothing has redeemed its token yet.
 */
export function shouldShowVerifyEmailCard(user: { email?: string | null; emailVerified?: boolean }): boolean {
  return Boolean(user.email) && user.emailVerified === false;
}

/** What is still wanted of an account's e-mail address: the profile and home both say it. */
export function emailTodo(user: { email?: string | null; emailVerified?: boolean }) {
  if (shouldShowVerifyEmailCard(user)) return "profile.verifyEmailTitle";
  if (shouldShowAddEmailCard(user)) return "profile.addEmailTitle";
  return undefined;
}
