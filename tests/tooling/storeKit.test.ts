import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { kitProblems, pictureOf, SITE_MARK, siteFolderProblem } from "../../scripts/store/kit.ts";
import { staleTranslations } from "../../scripts/store/legal.ts";
import { GAME_URL } from "../../scripts/store/siteHome.ts";
import { licencesPage, notFoundPage, PAGES, ROBOTS, siteShell, SITEMAP } from "../../scripts/store/sitePages.ts";
import { ico } from "../../scripts/store/webp.ts";
import { loadCatalog } from "../../shared/i18n.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const REPO_KIT = path.join(ROOT, "store");
const REPO_SITE = path.join(ROOT, "website");

/** A header-only JPEG: an APP0 segment, then the frame that carries the size. */
function jpeg(w: number, h: number): Buffer {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]);
  const frame = Buffer.from([0xff, 0xc0, 0x00, 0x0b, 0x08, 0, 0, 0, 0, 0x01, 0x01, 0x11, 0x00]);
  frame.writeUInt16BE(h, 5);
  frame.writeUInt16BE(w, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, frame, Buffer.alloc(8)]);
}

function png(w: number, h: number, colourType: number): Buffer {
  const file = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(file);
  file.writeUInt32BE(w, 16);
  file.writeUInt32BE(h, 20);
  file[25] = colourType;
  return file;
}

describe("the App Store kit's check", () => {
  let dir: string;
  let kit: string;
  before(() => (dir = mkdtempSync(path.join(tmpdir(), "store-kit-"))));
  after(() => rmSync(dir, { recursive: true, force: true }));
  beforeEach(() => {
    const root = mkdtempSync(path.join(dir, "kit-"));
    kit = path.join(root, "store");
    for (const part of ["metadata", "sq"]) cpSync(path.join(REPO_KIT, part), path.join(kit, part), { recursive: true });
    cpSync(REPO_SITE, path.join(root, "website"), { recursive: true });
    for (const lang of ["en-US", "en-GB", "it"]) {
      for (const field of ["support_url", "marketing_url", "privacy_url"]) put(`metadata/${lang}/${field}.txt`, "https://murlan.test/");
    }
    put("screenshots/captions.json", JSON.stringify({ "1-table": Object.fromEntries(["en-US", "it", "sq"].map((lang) => [lang, { kicker: "One", title: "Two\nthree" }])) }));
    for (const lang of ["en-US", "it", "sq"]) put(`screenshots/${lang}/iphone/large-1-table.jpg`, jpeg(2868, 1320));
    for (const lang of ["en-US", "it"]) put(`screenshots/${lang}/iphone/medium-1-table.jpg`, jpeg(2622, 1206));
    for (const lang of ["en-US", "it"]) put(`screenshots/${lang}/ipad/pad-1-table.jpg`, jpeg(2752, 2064));
  });
  const put = (file: string, what: string | Buffer) => {
    mkdirSync(path.dirname(path.join(kit, file)), { recursive: true });
    writeFileSync(path.join(kit, file), what);
  };

  test("the repository's own texts pass once the site has an address", () => {
    assert.deepEqual(kitProblems(kit), []);
  });

  const DEFECTS: [name: string, file: string, what: string | Buffer | null, says: RegExp][] = [
    ["a missing file", "metadata/it/description.txt", null, /it\/description\.txt is missing/],
    ["a long subtitle", "metadata/it/subtitle.txt", "x".repeat(31), /it\/subtitle\.txt is 31 characters/],
    ["keywords counted in bytes", "metadata/en-GB/keywords.txt", `${"ë".repeat(49)},abc`, /is 102 bytes/],
    ["a keyword of the name", "metadata/en-US/keywords.txt", "murlan,joker", /repeats a word of the name or subtitle: murlan/],
    ["a word in two keywords", "metadata/en-US/keywords.txt", "big two,big fun", /has a word twice: big/],
    ["a space after a comma", "metadata/en-US/keywords.txt", "joker, friends", /a space beside a comma/],
    ["an address that is not https", "metadata/it/support_url.txt", "http://murlan.test/", /not an https address/],
    ["an empty Albanian text", "sq/description.txt", "", /sq\/description\.txt is missing or empty/],
    ["a placeholder on a support page", "../website/it/support.md", "TODO", /support\.md still holds a placeholder/],
    ["a placeholder", "metadata/it/privacy_url.txt", "REPLACE_WITH_SITE_URL/it/privacy/", /placeholder: REPLACE_WITH/],
    ["another platform's name", "metadata/it/description.txt", "Anche su Android", /names another platform: Android/],
    ["release notes for a first version", "metadata/it/release_notes.txt", "Ciao", /takes no "What's New"/],
    ["a demo password in a public repository", "metadata/review_information/demo_password.txt", "x", /demo_password\.txt is private/],
    ["a missing picture", "screenshots/it/iphone/medium-1-table.jpg", null, /medium-1-table\.jpg is missing/],
    ["a missing iPad picture", "screenshots/it/ipad/pad-1-table.jpg", null, /ipad\/pad-1-table\.jpg is missing/],
    ["a picture of the wrong size", "screenshots/it/iphone/large-1-table.jpg", jpeg(1320, 2868), /is 1320 x 2868, not 2868 x 1320/],
    ["a picture that is not one", "screenshots/it/iphone/large-1-table.jpg", "text", /neither a JPEG nor a PNG/],
    ["a picture with alpha", "screenshots/it/iphone/large-1-table.jpg", png(2868, 1320, 6), /has an alpha channel/],
    ["a picture without its kicker", "screenshots/captions.json", JSON.stringify({ "1-table": { "en-US": { title: "One" }, it: { kicker: "Uno", title: "Due" }, sq: { kicker: "Një", title: "Dy" } } }), /has no en-US kicker/],
    ["a picture nobody titled", "screenshots/it/iphone/large-7-old.jpg", jpeg(2868, 1320), /large-7-old\.jpg has no title/],
  ];
  for (const [name, file, what, says] of DEFECTS) {
    test(`refuses ${name}, and nothing else`, () => {
      if (what === null) rmSync(path.join(kit, file));
      else put(file, what);
      const problems = kitProblems(kit);
      assert.equal(problems.length, 1, problems.join("\n"));
      assert.match(problems[0], says);
    });
  }

  test("the committed pictures are complete and the right size", () => {
    assert.deepEqual(kitProblems(REPO_KIT).filter((p) => /screenshots|captions/.test(p)), []);
  });

  test("the translated legal pages follow the English ones", () => {
    assert.deepEqual(staleTranslations(ROOT), []);
  });

  test("the site's home page has every one of its words in every language", () => {
    const shapeOf = (value: unknown): unknown =>
      typeof value === "string" ? value.trim() !== "" : Object.fromEntries(Object.entries(value as object).map(([key, inner]) => [key, shapeOf(inner)]));
    const [en, ...translated] = ["en", "it", "sq"].map((lang) => shapeOf(JSON.parse(readFileSync(path.join(REPO_SITE, lang, "home.json"), "utf8"))));
    assert.doesNotMatch(JSON.stringify(en), /false/);
    for (const words of translated) assert.deepEqual(words, en);
  });

  test("the site's 404 page works from any depth, stays out of search and leads home in every language and to the game", async () => {
    const html = await notFoundPage();
    const links = [...html.matchAll(/\b(?:href|src)="([^"]*)"/g)].map(([, to]) => to);
    assert.deepEqual(links.filter((to) => !/^(\/|https:|mailto:)/.test(to)), []);
    for (const to of ["/", "/it/", "/sq/", GAME_URL, "/site.css"]) assert.ok(links.includes(to), `no link to ${to}`);
    assert.match(html, /<meta name="robots" content="noindex">/);
    assert.doesNotMatch(html, /rel="canonical"/);
  });

  const LANGUAGES = ["en", "it", "sq"] as const;
  const pageOf = (lang: (typeof LANGUAGES)[number], page: (typeof PAGES)[number]) => siteShell({ lang, page, title: "", body: "", up: "" });
  const dataOf = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(([, json]) => JSON.parse(json));

  test("each page of the site says what it is about in words no other page has", async () => {
    await Promise.all(LANGUAGES.map(loadCatalog));
    const said = [...LANGUAGES.flatMap((lang) => PAGES.map((page) => pageOf(lang, page))), licencesPage()].map((html) => /<meta name="description" content="([^"]+)">/.exec(html)?.[1]);
    assert.ok(said.every(Boolean));
    assert.equal(new Set(said).size, said.length, said.join("\n"));
  });

  test("the game is described to search engines on the three home pages, and the site named on its root alone", async () => {
    await Promise.all(LANGUAGES.map(loadCatalog));
    for (const lang of LANGUAGES) {
      const html = pageOf(lang, "");
      const data = dataOf(html);
      assert.deepEqual(data.map((of) => of["@type"]), [...(lang === "en" ? ["WebSite"] : []), ["VideoGame", "WebApplication"]]);
      const game = data.at(-1);
      assert.equal(game.url, GAME_URL);
      assert.match(game.image, new RegExp(`^https://.*/share/${lang}\\.jpg$`));
      assert.equal(game.offers.price, 0);
      assert.match(html, /hreflang="x-default" href="https:\/\/murlanroyale\.com\/"/);
      assert.deepEqual(dataOf(pageOf(lang, "support/")), []);
    }
  });

  test("every page of the site links its icons", async () => {
    await Promise.all(LANGUAGES.map(loadCatalog));
    for (const html of [...LANGUAGES.flatMap((lang) => PAGES.map((page) => pageOf(lang, page))), licencesPage(), await notFoundPage()])
      for (const link of [/<link rel="icon" href="[./]*icon\.webp">/, /<link rel="apple-touch-icon" href="[./]*apple-touch-icon\.png">/]) assert.match(html, link);
  });

  test("a favicon.ico names each picture's size and where in the file it lies", () => {
    const pictures = [png(16, 16, 6), Buffer.concat([png(48, 48, 6), Buffer.alloc(9)])];
    const file = ico(pictures);
    assert.deepEqual([0, 2, 4].map((at) => file.readUInt16LE(at)), [0, 1, 2]);
    pictures.forEach((picture, i) => {
      const entry = 6 + 16 * i;
      const at = file.readUInt32LE(entry + 12);
      assert.deepEqual([file[entry], file[entry + 1]], [picture.readUInt32BE(16), picture.readUInt32BE(20)]);
      assert.deepEqual(file.subarray(at, at + file.readUInt32LE(entry + 8)), picture);
    });
  });

  test("the site's map holds every page once, by its full address, and robots.txt names the map", () => {
    const at = [...SITEMAP.matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, to]) => to);
    assert.equal(at.length, PAGES.length * LANGUAGES.length + 1);
    assert.equal(new Set(at).size, at.length);
    for (const to of ["https://murlanroyale.com/", "https://murlanroyale.com/sq/privacy/", "https://murlanroyale.com/licences/"]) assert.ok(at.includes(to), to);
    assert.match(ROBOTS, /^Sitemap: https:\/\/murlanroyale\.com\/sitemap\.xml$/m);
  });

  test("the site is written only to an empty folder or its own", () => {
    const root = path.join(dir, "repo");
    const out = path.join(dir, "site");
    assert.match(siteFolderProblem(root, dir)!, /holds or is inside/);
    assert.match(siteFolderProblem(root, path.join(root, "x"))!, /holds or is inside/);
    assert.equal(siteFolderProblem(root, out), null);
    mkdirSync(out);
    writeFileSync(path.join(out, "README.md"), "another project");
    assert.match(siteFolderProblem(root, out)!, /not empty/);
    writeFileSync(path.join(out, "README.md"), SITE_MARK);
    assert.equal(siteFolderProblem(root, out), null);
  });

  test("a PNG without alpha is read as one", () => {
    assert.deepEqual(pictureOf(png(2868, 1320, 2)), { w: 2868, h: 1320, alpha: false });
  });
});
