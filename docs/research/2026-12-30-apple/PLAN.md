# Sign in with Apple, Game Center, Game Mode: the plan

Tickets #2414 and #2418. Three parts built at once; this file is the contract between them.

## Decisions

- iPhone and iPad only. Web and Android show nothing new.
- An existing account is linked only after its password is proved, and only when Apple's address equals an address that
  account has verified. An unverified address links nothing.
- Apple's address arrives verified, so a new account keeps it as verified. A hidden (relay) address is an address like any other.
- Deleting an account revokes Apple's token, best effort: a failure is logged and never stops the deletion.
- The game's own ranking and achievements stay the truth. Game Center only receives them.
- Game Mode is the system's to switch on. An app declares support in Info.plist; no API starts it for one match.

## The contract: `POST /api/auth/apple`

Body: `{ identityToken, authorizationCode?, username?, password?, locale? }`. `password` is an existing account's, for linking.

| Case | Answer |
|---|---|
| Subject known | 200, the same session user as login |
| Subject unknown, address verified on an account, no `password` | 409 `APPLE_LINK_REQUIRED` |
| The same, with `password` | right: links and 200; wrong: 401 with `password: INVALID_CREDENTIALS` |
| Subject unknown, no such account, no `username` | 409 `APPLE_USERNAME_REQUIRED` |
| The same, with `username` | creates and 200; taken: 409 with `username: USERNAME_TAKEN` |
| Token refused | 401 `APPLE_TOKEN_INVALID` |
| Apple's keys unreachable | 503 `APPLE_UNAVAILABLE` |
| Suspended | as login does |

The client sends the same `identityToken` again with the name or password. The authorization code works once, so the
server exchanges it only on the request that signs in, links or creates.

The session user gains `hasPassword: boolean`; absent in a cached copy means true. Profile offers a password change only when true.

## Parts

1. Server: the route, `shared/schema.ts` and its migration, `httpSchemas`, every reader of `users.password`, deletion, legal text.
2. App: the button, `loginWithApple`, the two follow-up steps, profile, words in three languages.
3. Game Center module, sync, dashboard button; Game Mode in Info.plist; store and privacy text for both.
