# ADR-0030: A service worker keeps one build

**Status:** Accepted
**Date:** 2026-12-28

## Context

The owner asked for near-instant repeat visits and for a table against bots with no network on the
web. That takes a service worker, whose known danger is a player held on an old build against a newer
server: a cached page keeps loading, and every reload loads it again.

What a visit fetches, home then a first table against bots, Italian, 844 × 390 at DPR 3: 4.4 MB on home,
the table's own chunk among it, then 0.68 MB of pictures, 0.95 MB of music and a 0.7 KB script at the
table. The build's files are 14 MB, three languages, six cloths and every size of picture.

## Decision

1. **A page is always the server's while the server answers.** The worker asks the network first and
   answers with the kept page only when there is no network, when the server fails (5xx), or after 3 s.
   It answers for the app's own screens alone (`server/http/clientRoutes.ts`), GET, same origin;
   `/api`, `/socket.io`, `/admin`, `/health`, the legal pages and any `Range` request it never touches.
   It asks without a navigation preload: a browser sends one for the addresses the worker leaves alone too, and
   a link that works once was asked for twice.
2. **What is kept is one build, whole.** `/sw.js` is `public/sw.js` behind the list of this build's files,
   written by the server at boot (`server/http/serviceWorker.ts`), so a deploy is a new worker with a cache
   of its own name. Its page is kept only beside the scripts that page names; the page a visit is given
   is never stored. The cache before it is deleted once no tab uses it, one that never came into use when the next is installed, and the pictures both builds
   share are carried over.
3. **Installed after the opening, at idle:** the page, its scripts, fonts and opening art, then one file at
   a time the other scripts and the small card faces and backs. Most is in the browser's cache by then;
   what is new on the line is 0.36 MB. A browser asking to save data keeps the first group only.
   Every other file of the build is kept once it is used, and an art file not yet kept has its drawn
   stand-in at the table.
4. **A build that is refused or fails lets go of the worker.** Every reload the app offers
   (`lib/device/freshReload.web.ts`) unregisters it first, so that the page comes from the server however slow the line.
5. **The kill switch is `WEB_SERVICE_WORKER=off`** (`docs/operations/DEPLOY-RUNBOOK.md` § The service worker).
6. **Written by hand, not with Workbox**, which would be an install and a build step for about a hundred
   lines.

## Consequences

- With 150 ms to the server and 4x CPU, a repeat visit's opening starts a quarter to a third sooner
  (`docs/engineering/WEB-PERF.md` § What a repeat visit waits for).
- A tab left open over a deploy stays on its own build, as before, and still finds its own chunks. Until
  that tab closes, a visit with no network opens the build before; it can only play bots.
- A line slower than 3 s for one small page may open the kept build against a newer server. The protocol
  version turns it away where they differ, and decision 4 recovers.
- About 8 MB of storage. A browser that refuses it plays as before, without the offline game.
- A new file under `public/` that a page needs with no network has to be content-hashed, a font or a
  `.webp`, or it is not kept.
- The same worker shows web push notifications and opens their page. Retiring it, or a reload that
  unregisters it, ends the browser's subscription until the next visit to the Friends screen.
