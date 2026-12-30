/**
 * `npm run store:check`: whether store/ is ready to type into App Store Connect and Google Play. Exit 1 on
 * anything missing, over a limit or left as a placeholder. `-- --live` also opens every address, and
 * compares the published legal pages with the texts here.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { kitProblems, urlsOf } from "./kit.ts";
import { loadCatalog, type Locale } from "../../shared/i18n.ts";
import { staleTranslations } from "./legal.ts";
import { BASE, innerPage, LANGS } from "./sitePages.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const KIT = path.join(ROOT, "store");
const OPEN_TIMEOUT_MS = 15_000;

const problems = [...kitProblems(KIT), ...staleTranslations(ROOT)];
for (const file of ["legal/TERMS.md", "website/it/terms.md", "website/sq/terms.md"]) {
  // The notice is a quote at the head of the document, and App Review reads the page it would be published on.
  if (/^> \*\*(Draft|Bozza)/m.test(readFileSync(path.join(ROOT, file), "utf8"))) problems.push(`${file} still calls itself a draft for legal review`);
}
const { ascAppId, appleId } = JSON.parse(readFileSync(path.join(ROOT, "eas.json"), "utf8")).submit.production.ios;
if (!/^\d+$/.test(ascAppId)) problems.push(`eas.json still holds a placeholder: ascAppId is ${ascAppId} (#27)`);
if (appleId !== undefined) problems.push("eas.json names an appleId: remove the line, this repository is public (EXPO_APPLE_ID, #27)");

if (process.argv.includes("--live")) {
  await Promise.all(urlsOf(KIT).filter((url) => URL.canParse(url)).map(async (url) => {
    try {
      const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(OPEN_TIMEOUT_MS) });
      if (res.status !== 200) problems.push(`${url} answers ${res.status}`);
    } catch (err) {
      problems.push(`${url} does not open: ${(err as Error).message}`);
    }
  }));
  await Promise.all((Object.keys(LANGS) as Locale[]).flatMap((lang) => (["privacy/", "terms/"] as const).map(async (page) => {
    await loadCatalog(lang);
    const url = `${BASE}${LANGS[lang].at}${page}`;
    try {
      // GitHub Pages caches for ten minutes; an address of its own reads past that.
      const res = await fetch(`${url}?checked=${Date.now()}`, { signal: AbortSignal.timeout(OPEN_TIMEOUT_MS) });
      if (res.status !== 200) problems.push(`${url} answers ${res.status}`);
      else if ((await res.text()) !== innerPage(page, lang).html) problems.push(`${url} is not what this checkout generates: publish the site again (\`npm run release -- site\`)`);
    } catch (err) {
      problems.push(`${url} could not be compared: ${(err as Error).message}`);
    }
  })));
}
for (const problem of problems) console.error(`✗ ${problem}`);
console.log(problems.length === 0 ? "the store kit is complete" : `${problems.length} to fix before submission`);
process.exitCode = problems.length === 0 ? 0 : 1;
