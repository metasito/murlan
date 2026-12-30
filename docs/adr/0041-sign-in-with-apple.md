# 0041. Sign in with Apple, on iPhone and iPad

**Status:** Accepted
**Date:** 2026-12-30
**Decided by:** the owner: "LOGIN WITH Apple, is it implemented? if not do it."

## Context

Every account had a username, a password and an address it verified by a mailed code. App Store
guideline 4.8 does not ask for Apple's sign-in while the app has no other third-party one: this is a
convenience (#2414).

## Decision

1. iPhone and iPad only. Web and Android would need a Services ID and a return URL, and show nothing new.
2. `users.password` is nullable. An account without one fails a password check in the time a wrong
   password takes, and gets a password through the ordinary reset by email.
3. An existing account is linked only when Apple's address equals one that account has verified, and only
   after its password is proved. An address Apple does not call verified is dropped, not stored.
4. A new account still picks a username, and keeps Apple's address as verified. A hidden (relay) address
   is an address like any other.
5. The account is found by Apple's subject alone, never by address. An account whose address comes with
   a different subject is linked again, by its password, and the new subject replaces the old.
6. Deleting an account revokes Apple's token after the deletion commits. A failure is logged and never
   stops the deletion. The refresh token is stored for this alone and never leaves the server.
7. The server has no switch that swaps Apple's keys: tests stand in for Apple at `fetch`.

## Consequences

- Without `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` everything works except revocation, and an account that
  signs in meanwhile has no token to revoke until it signs in again.
- Whatever reads `users.password` handles null.
- An identity token carries no nonce, so one stolen from a device is usable for the five minutes the server takes it.
- Those five minutes are the life of Apple's authorization code: a player who takes longer over the username or password starts again
  from Apple's button, or the deletion would have no token to revoke.
