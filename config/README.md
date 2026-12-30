# Config

Settings of the tools that can be told where to look. A config stays at the repository's root only when its tool
looks nowhere else (`app.json`, `eas.json`, `metro.config.js`, `babel.config.js`, `eslint.config.js`,
`jest.config.js`, `tsconfig.json`, `fingerprint.config.js`).

| File | For |
| --- | --- |
| `eslint/` | The rules `eslint.config.js` loads: `base.cjs`, this repository's own `guards.cjs`, and the `selectors.cjs` tests read too |
| `drizzle.config.ts` | `npm run db:generate` |
| `stryker.config.mjs` | Mutation testing (`.github/workflows/mutation.yml`) |
| `tsconfig.strictIndexed.json` | `npm run typecheck:strict` |

Environment variables are not here: the server's are in `docs/operations/DEPLOY-RUNBOOK.md` § Secrets.
