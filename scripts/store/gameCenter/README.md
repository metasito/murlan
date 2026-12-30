# Apple setup, by script

Turns on Sign in with Apple and sets up Game Center in App Store Connect: the leaderboard, the ten achievements with
their words (en-US, en-GB, it) and pictures, Game Center on the version being prepared, and all eleven in a draft
submission. By hand it is `store/app-store-connect.md` § Game Center. It never deletes, changes or submits anything; what
differs from the app it lists under "look at".

## Your steps

1. App Store Connect, Users and Access, Integrations, App Store Connect API, **Team Keys**: generate a key with the role
   **Admin** (an individual key cannot turn on capabilities). Download the `.p8` file: Apple gives it once.
2. GitHub, this repository, Settings, Secrets and variables, Actions, add three secrets: `ASC_KEY_ID`, the key's id;
   `ASC_ISSUER_ID`, the issuer id above the list of keys; `ASC_PRIVATE_KEY`, the whole text of the `.p8` file.
3. Run the last **Apple setup** run again, or push to `claude/game-center-release-2`. Its log lists what is missing and ends
   with one or two hashes: Sign in with Apple alone, and everything. Nothing has been sent.
4. To accept one, commit its hash as the only line of a new file beside this one, named approved-plan, in the last commit
   of a push. If the plan has changed since, nothing is sent.
5. For Game Center, push again some minutes later: that plan puts all eleven in the draft submission. Accept it the same way.
6. Revoke the key and delete the secrets.

Then add the app's version to the same draft and submit it yourself.

A new capability makes the current provisioning profile invalid: the next build needs a fresh one. A run that stops halfway
keeps what it made, and the next plan holds the rest. This repository's logs are public: they show the plan and Apple's
error texts, never a secret.
