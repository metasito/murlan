# Website

The words, app screens and legal translations of the public site, `https://murlanroyale.com`, one folder a
language. The site is a repository of its own (`metasito/murlan-royale`, GitHub Pages) and is generated from here,
never edited there:

```sh
npm run store:screens            # take the app screens again, when those screens change
npm run store:site -- <folder>   # write the site into its repository, then push that
npm run store:check              # fails while a legal translation is older than its English original
```

Its layout is `scripts/store/site.ts` and `siteHome.ts`; its headlines are `store/screenshots/captions.json`; the
English legal texts are `legal/`. More: `store/README.md` § The public site.
