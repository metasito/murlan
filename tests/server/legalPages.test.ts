import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import express from "express";
import { __testables } from "../../server/app.ts";
import { renderLegalPage } from "../../server/http/legalPages.ts";
import { LEGAL_PAGES, type LegalPage } from "../../shared/legalPages.ts";

const SHELL = "<!doctype html><title>the SPA shell</title>";
const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const SOURCES: Record<Exclude<LegalPage, "licences">, string> = { privacy: "legal/PRIVACY.md", terms: "legal/TERMS.md" };
const roots: string[] = [];
const servers: http.Server[] = [];
const ports = { web: 0, bare: 0 };

async function listen(withWebBuild: boolean) {
  const root = mkdtempSync(path.join(tmpdir(), "murlan-legal-pages-"));
  roots.push(root);
  if (withWebBuild) {
    mkdirSync(path.join(root, "dist"));
    writeFileSync(path.join(root, "dist", "index.html"), SHELL);
  }
  process.chdir(root);
  const app = express();
  __testables.configureWebBuild(app);
  const server = app.listen(0);
  servers.push(server);
  await new Promise((resolve) => server.once("listening", resolve));
  return (server.address() as AddressInfo).port;
}

before(async () => {
  ports.web = await listen(true);
  ports.bare = await listen(false);
  process.chdir(repoRoot);
});

after(async () => {
  for (const server of servers) await new Promise((resolve) => server.close(resolve));
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** `agent: false`, as in `tests/server/logRedaction.test.ts`: a pooled socket aborts `--test-force-exit`. */
function get(port: number, target: string, headers: http.OutgoingHttpHeaders = {}) {
  return new Promise<{ status: number; type: string; body: string }>((resolve, reject) => {
    const req = http.get({ host: "127.0.0.1", port, path: target, agent: false, headers }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, type: res.headers["content-type"] ?? "", body }));
    });
    req.on("error", reject);
  });
}

const escaped = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

test("the fixture's SPA shell answers an unknown path, so a fall-through would show", async () => {
  const res = await get(ports.web, "/no-such-page");
  assert.equal(res.body, SHELL);
});

for (const page of Object.keys(SOURCES) as (keyof typeof SOURCES)[]) {
  const source = readFileSync(path.join(repoRoot, SOURCES[page]), "utf8");
  const headings = [...source.matchAll(/^#{1,2} (.+)$/gm)].map((m) => m[1]!.replace(/^Murlan /, "Murlan Royale "));

  for (const [label, port] of [["with a web build", "web"], ["without a web build", "bare"]] as const) {
    test(`${label}, ${LEGAL_PAGES[page]} serves ${SOURCES[page]} as a readable page`, async () => {
      assert.ok(headings.length >= 3, `${SOURCES[page]} has ${headings.length} headings; the check would read nothing`);
      const res = await get(ports[port], LEGAL_PAGES[page]);
      assert.equal(res.status, 200);
      assert.match(res.type, /^text\/html/);
      assert.notEqual(res.body, SHELL);
      assert.match(res.body, /<meta name="viewport"/);
      for (const heading of headings) assert.ok(res.body.includes(escaped(heading)), `${LEGAL_PAGES[page]} is missing "${heading}"`);
      assert.equal(/<script/i.test(res.body), false);
    });
  }
}

test("/licences names every package the app depends on, with the licence texts", async () => {
  const { dependencies } = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8")) as { dependencies: Record<string, string> };
  const names = Object.keys(dependencies);
  assert.ok(names.length > 20, `package.json lists ${names.length} dependencies; the check would read nothing`);
  const res = await get(ports.web, LEGAL_PAGES.licences);
  assert.equal(res.status, 200);
  assert.deepEqual(names.filter((name) => !res.body.includes(`${name} `)), [], "run node scripts/build/build-notices.mjs");
  for (const text of ["Permission is hereby granted", "Apache License", "SIL OPEN FONT LICENSE"]) assert.ok(res.body.includes(text), text);
});

test("a sibling page named in backticks is a link", () => {
  assert.ok(renderLegalPage("see `/licences`, not `/x`").includes('<a href="/licences">/licences</a>, not <code>/x</code>'));
});

test("markup in a document reaches the page as text", () => {
  const html = renderLegalPage("# A <b>title</b>\n\n<script>alert(1)</script> & more");
  assert.match(html, /<title>A &lt;b&gt;title&lt;\/b&gt;<\/title>/);
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt; &amp; more"));
  assert.equal(/<script|<b>/.test(html), false);
});

test("the page is titled Murlan Royale, links back to the app and sets the brand fonts", () => {
  const html = renderLegalPage("# Murlan — Terms of Use\n\n## One\n\n- a", "it");
  assert.match(html, /<title>Murlan Royale — Terms of Use<\/title>/);
  assert.match(html, /<html lang="it">/);
  assert.ok(html.includes('<a class="back" href="/" aria-label="Torna a Murlan Royale">'));
  assert.ok(html.includes("<h2>One</h2>") && html.includes("<ul><li>a</li></ul>"));
  assert.ok(html.includes('font-family: "SpecialGothic_Title"') && html.includes("/fonts/SpecialGothic_Text.woff2"));
});

test("the head is in the game's language, or else the browser's, round a text that says which it is in", async () => {
  const [asked, browsers, text] = await Promise.all([
    get(ports.web, `${LEGAL_PAGES.privacy}?lang=it`),
    get(ports.web, LEGAL_PAGES.privacy, { "Accept-Language": "sq" }),
    get(ports.web, LEGAL_PAGES.privacy),
  ]);
  assert.match(asked.body, /<html lang="it">/);
  assert.match(asked.body, /<p class="title">Informativa sulla privacy<\/p>/);
  assert.match(asked.body, /aria-label="Torna a Murlan Royale"/);
  assert.match(browsers.body, /<p class="title">Politika e privatësisë<\/p>/);
  const words = (page: { body: string }) => /<main[^>]*>([\s\S]*)<\/main>/.exec(page.body)![1];
  assert.match(asked.body, /<main lang="en">/);
  assert.equal(words(asked), words(text));
});

test("no Accept-Language, or only a wildcard or an unsupported language, reads in the default", async () => {
  for (const headers of [{}, { "Accept-Language": "*" }, { "Accept-Language": "fr" }] as const) {
    const res = await get(ports.web, LEGAL_PAGES.privacy, headers);
    assert.match(res.body, /<html lang="en">/, JSON.stringify(headers));
  }
  const albanian = await get(ports.web, LEGAL_PAGES.privacy, { "Accept-Language": "sq" });
  assert.match(albanian.body, /<html lang="sq">/);
});

test("app.ts sits at the bundle's depth, so its path to legal/ holds in server_dist/ too", () => {
  const build = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8")).scripts["server:build"] as string;
  const outdir = /--outdir=(\S+)/.exec(build)?.[1];
  assert.ok(outdir, "server:build names no --outdir");
  const depth = (p: string) => p.split(/[\\/]/).filter(Boolean).length;
  const appDir = path.relative(repoRoot, path.dirname(fileURLToPath(import.meta.resolve("../../server/app.ts"))));
  assert.equal(depth(appDir), 1);
  assert.equal(depth(outdir), depth(appDir), `server:build writes to ${outdir}, but app.ts sits in ${appDir}`);
});
