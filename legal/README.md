# Legal

`PRIVACY.md` and `TERMS.md` are the only originals. The server serves them at `/privacy` and `/terms`
(`server/http/legalPages.ts`) and the public site publishes them, with the translations in `website/`.
After a change, update those translations and run `npm run store:check`.
