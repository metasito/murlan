/**
 * Writes server/http/thirdPartyNotices.ts, the text served at /licences: every package the app
 * depends on, its copyright line, each licence's text once, and the bundled fonts.
 *
 *   node scripts/build/build-notices.mjs      (after adding or upgrading a dependency)
 *
 * shortcut: npm packages, fonts and the native libraries named in NATIVE below; what React Native
 * itself pulls through CocoaPods or Gradle is not audited, so do that before relying on the list.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (/** @type {string} */ file) => readFileSync(file, "utf8").replace(/\r\n?/g, "\n").trim();

/** Where Node would find `name` from `from`. */
function locate(/** @type {string} */ name, /** @type {string} */ from) {
  const dirs = createRequire(path.join(from, "package.json")).resolve.paths(name) ?? [];
  return dirs.map((dir) => path.join(dir, name)).find((dir) => existsSync(path.join(dir, "package.json"))) ?? null;
}

const queue = Object.keys(JSON.parse(read(path.join(ROOT, "package.json"))).dependencies).map((name) => [name, ROOT]);
const packages = new Map();
for (const [name, from] of queue) {
  const dir = locate(name, from);
  if (!dir) continue;
  const json = JSON.parse(read(path.join(dir, "package.json")));
  const key = `${name} ${json.version}`;
  if (packages.has(key)) continue;
  const licence = String(json.license ?? json.licenses?.map((/** @type {{type: string}} */ l) => l.type).join(" OR "));
  const files = readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && !/\.(js|ts|json)$/.test(f)).sort();
  const texts = files.map((f) => ({ name: f, text: read(path.join(dir, f)) }));
  const lines = texts
    .flatMap((t) => t.text.split("\n"))
    .map((l) => l.replace(/^[\s/*#]+/, "").trim())
    // A holder's line, not the licence's own prose about copyright, its template, or the GPL's author.
    .filter((l) => /^([Cc]opyright:?\s+(\(c\)|©|\d|[A-Z[])|\(c\)\s*\d|©\s*\S)|original work [Cc]opyright/.test(l))
    .filter((l) => !/^copyright\s+(notice|holder|owner|license|licence)\b|[[{<](yyyy|year|name)|Free Software Foundation/i.test(l));
  const author = typeof json.author === "string" ? json.author : json.author?.name;
  packages.set(key, { key, licence, texts, holder: [...new Set(lines)].join("; ") || author || "its authors" });
  for (const dep of Object.keys({ ...json.dependencies, ...json.optionalDependencies })) queue.push([dep, dir]);
}

const list = [...packages.values()].sort((a, b) => a.key.localeCompare(b.key, "en"));

/** What marks each licence's full text among the files the packages ship. */
const MARKS = {
  MIT: /Permission is hereby granted, free of charge/,
  ISC: /Permission to use, copy, modify, and(\/or)? distribute this software for any\s+purpose with or without fee is hereby granted, provided/i,
  "BSD-2-Clause": /^(?![\s\S]*endorse or promote)[\s\S]*Redistribution and use in source and binary forms/,
  "BSD-3-Clause": /Redistribution and use in source and binary forms[\s\S]*endorse or promote/,
  "Apache-2.0": /Apache License\s+Version 2\.0[\s\S]*TERMS AND CONDITIONS/,
  "BlueOak-1.0.0": /Blue Oak Model License/,
  "0BSD": /Permission to use, copy, modify, and\/or distribute this software for any\s+purpose with or without fee is hereby granted\.\s/i,
  "MPL-2.0": /Mozilla Public License,? [Vv]ersion 2\.0/,
  Unlicense: /This is free and unencumbered software/,
  "CC0-1.0": /CC0 1\.0 Universal/,
  "CC-BY-4.0": /Attribution 4\.0 International/,
  "Python-2.0": /PYTHON SOFTWARE FOUNDATION LICENSE/,
};
/** Short licences a package may name without shipping the words. */
const SPELLED = {
  "0BSD":
    "Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.",
};
const fenced = (/** @type {string} */ text) => "```\n" + text + "\n```";
const allTexts = list.flatMap((p) => p.texts.map((t) => t.text)).sort((a, b) => a.length - b.length);
/** A package offering a choice (`A OR B`) is taken under the first it names. */
const used = new Set(list.map((p) => p.licence.replace(/^\(/, "").split(/ OR |\)/)[0]));
const licences = [...used].sort().map((id) => {
  const mark = MARKS[/** @type {keyof typeof MARKS} */ (id)];
  const text = (mark && allTexts.find((t) => mark.test(t))) ?? SPELLED[/** @type {keyof typeof SPELLED} */ (id)];
  if (!text) throw new Error(`no licence text for ${id}: ${list.filter((p) => p.licence.includes(id)).map((p) => p.key)}`);
  return `## ${id}\n\n${fenced(text)}`;
});
const notices = list.flatMap((p) => p.texts.filter((t) => /^notice/i.test(t.name)).map((t) => `## Notice of ${p.key}\n\n${fenced(t.text)}`));
if (!locate("@expo/vector-icons", ROOT)) throw new Error("@expo/vector-icons is not installed");

const pffft = read(path.join(locate("react-native-audio-api", ROOT) ?? ROOT, "common/cpp/audioapi/libs/pffft/pffft.h"));
const NATIVE = [
  "Skia (in the iOS and Android apps, and as CanvasKit on the web): Copyright (c) 2011 Google Inc. BSD-3-Clause.",
  "Portions of this software are copyright The FreeType Project (www.freetype.org). This software is based in part on the work of the Independent JPEG Group.",
  "- miniaudio: Copyright 2023 David Reid. MIT No Attribution or public domain.",
  "- moodycamel::ConcurrentQueue: Copyright (c) 2013-2020, Cameron Desrochers. Simplified BSD.",
  "- Oboe (Android): Copyright The Android Open Source Project. Apache-2.0.",
  "- PFFFT, under its own terms:",
].join("\n\n");

const markdown = [
  "# Open-source licences",
  "Murlan Royale is built with the software and fonts below. Each belongs to its authors and is used under its own licence.",
  "## Fonts",
  "Special Gothic, under the SIL Open Font License 1.1. Ionicons, under the MIT License, Copyright (c) 2015-present Ionic (http://ionic.io/).",
  fenced(read(path.join(ROOT, "assets", "fonts", "SpecialGothic.OFL.txt"))),
  "## Native libraries",
  NATIVE,
  fenced(pffft.slice(pffft.indexOf("/*"), pffft.indexOf("*/") + 2)),
  "## Packages",
  list.map((p) => `- ${p.key} (${p.licence}): ${p.holder}`).join("\n"),
  ...licences,
  ...notices,
].join("\n\n");

writeFileSync(
  path.join(ROOT, "server", "http", "thirdPartyNotices.ts"),
  `// Generated by scripts/build/build-notices.mjs; do not edit.\nexport const THIRD_PARTY_NOTICES: string = ${JSON.stringify(markdown)};\n`,
);
console.log(`${list.length} packages, ${licences.length} licences, ${markdown.length} characters`);
