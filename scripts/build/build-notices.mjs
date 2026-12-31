/**
 * Writes server/http/thirdPartyNotices.ts, the text served at /licences: every package the app
 * depends on, its copyright line, each licence's text once, and the bundled fonts.
 *
 *   node scripts/build/build-notices.mjs      (after adding or upgrading a dependency)
 *
 * shortcut: the native libraries are a hand-kept list (NATIVE below), read off the podspecs, Gradle
 * files and binaries of the versions shipped on 2026-12-30, and the names left in a built iPhone app.
 * The transitive Maven list of a real Android build is not audited, nor are the versions Gradle
 * resolves to; do that after an SDK upgrade.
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
const inPackage = (/** @type {string} */ name, /** @type {string} */ file) => read(path.join(locate(name, ROOT) ?? ROOT, file));
const audio = (/** @type {string} */ file) => inPackage("react-native-audio-api", `common/cpp/audioapi/${file}`);
const holders = (/** @type {string} */ text) => [...text.matchAll(/(?:Copyright ?)?\(C\)[^\n]*/gi)].map((m) => m[0].replace(/\s+/g, " ").trim()).join("; ");
const bsdiff = inPackage("expo-updates", "vendor/bspatch/LICENSE");
const base64 = audio("libs/base64/base64.h");

const NATIVE = [
  "Skia (in the iOS and Android apps, and as CanvasKit on the web): Copyright (c) 2011 Google Inc. BSD-3-Clause.",
  "Portions of this software are copyright The FreeType Project (www.freetype.org). This software is based in part on the work of the Independent JPEG Group.",
  "- miniaudio: Copyright 2023 David Reid. MIT No Attribution or public domain.",
  "- moodycamel::ConcurrentQueue: Copyright (c) 2013-2020, Cameron Desrochers. Simplified BSD.",
  "- Oboe (Android): Copyright The Android Open Source Project. Apache-2.0.",
  "- Hermes: Copyright (c) Meta Platforms, Inc. and affiliates. MIT.",
  "- Folly: Apache-2.0.",
  "- glog: Copyright (c) 2008, Google Inc. BSD-3-Clause. Includes code Copyright (c) 2003-2008, Jouni Malinen <j@w1.fi> and contributors, under BSD terms.",
  "- double-conversion: Copyright 2006-2011, the V8 project authors. BSD-3-Clause.",
  "- {fmt}: Copyright (c) 2012 - present, Victor Zverovich and {fmt} contributors. MIT.",
  "- fast_float: Copyright (c) 2021 The fast_float authors. MIT.",
  "- Boost: Boost Software License 1.0, below.",
  "- Expat (in Skia): Copyright (c) 1998-2000 Thai Open Source Software Center Ltd and Clark Cooper; Copyright (c) 2001-2025 Expat maintainers. MIT.",
  "- libwebp (in Skia): Copyright (c) 2010, Google Inc. BSD-3-Clause.",
  "- Wuffs (in Skia): Apache-2.0.",
  "- DNG SDK (in Skia): This product includes DNG technology under license by Adobe Systems Incorporated.",
  "- piex (in Skia): Copyright 2015 Google Inc. Apache-2.0.",
  "- libjpeg-turbo (in Skia): Copyright (C) 1991-2024 The libjpeg-turbo Project and many others. The Independent JPEG Group's terms, met by the sentence above.",
  "- libpng, zlib and HarfBuzz (in Skia): their own terms, below.",
  "- libgrapheme (iOS): Copyright 2019-2022 Laslo Hunhold <dev@frign.de>. ISC.",
  "- SocketRocket (iOS): Copyright (c) 2016-present, Facebook, Inc. BSD-3-Clause.",
  "- Reachability.swift (iOS): Copyright (c) 2016 Ashley Mills. MIT.",
  "- Fresco (Android): Copyright (c) Meta Platforms, Inc. and affiliates. MIT.",
  "- SoLoader, fbjni (Android): facebook. Apache-2.0.",
  "- Yoga ProGuard annotations (Android): facebook. MIT.",
  "- Infer annotations (Android): MIT.",
  "- OkHttp, Okio, zstd-kmp (Android): Square, Inc. Apache-2.0. OkHttp carries the Public Suffix List (https://publicsuffix.org/list/public_suffix_list.dat) under the Mozilla Public License 2.0 (https://mozilla.org/MPL/2.0/).",
  "- Brotli decoder (Android): Copyright (c) 2009, 2010, 2013-2016 by the Brotli Authors. MIT.",
  "- AndroidX libraries and Material Components (Android): The Android Open Source Project. Apache-2.0.",
  "- Kotlin standard library and coroutines (Android): Kotlin Team. Apache-2.0.",
  "- Apache Commons IO (Android): Copyright 2001-2008 The Apache Software Foundation. Apache-2.0. This product includes software developed by The Apache Software Foundation (http://www.apache.org/).",
  "- Apache Commons Codec (Android): Copyright 2002-2014 The Apache Software Foundation. Apache-2.0. This product includes software developed at The Apache Software Foundation (http://www.apache.org/). Includes code Copyright (c) 2008 Alexander Beider & Stephen P. Morse, and test data Copyright (C) 2002 Kevin Atkinson.",
  "- Gson (Android): Copyright 2008 Google Inc. Apache-2.0.",
  "- ShortcutBadger (Android): Copyright 2014 Leo Lin. Apache-2.0.",
  "- JSR-305 annotations, javax.inject (Android): Apache-2.0.",
  "- Expo Modules v2 and Pika (Android): Expo. MIT.",
  "- Firebase Cloud Messaging (Android): The Apache Software License, Version 2.0.",
  "- Google Play Install Referrer (Android): Android Software Development Kit License.",
  `- bsdiff (bspatch): ${bsdiff.match(/Copyright [^\n]*/)?.[0]}. BSD-2-Clause.`,
  `- r8brain-free-src: ${holders(audio("dsp/r8brain/r8bbase.h")) || holders(audio("dsp/r8brain/r8butil.h"))}. MIT.`,
  `- Ooura FFT (in r8brain): ${holders(audio("dsp/r8brain/fft/fft4g.h"))}. Modified and used with permission granted by the license.`,
  `- PFFFT double (in r8brain), on the PFFFT terms below: ${holders(audio("dsp/r8brain/fft/pffft_double.c").split("Based on")[0] ?? "")}.`,
  "- PFFFT, under its own terms:",
].join("\n\n");

/** Licences of native libraries that the page does not otherwise print. */
const OWN = [
  ["bzip2 (Android)", inPackage("expo-updates", "android/src/main/cpp/third-party/bzip2/LICENSE")],
  ["base64 (in react-native-audio-api)", `${base64.slice(base64.indexOf("Copyright"), base64.indexOf("*/"))}\n${base64.match(/Copyright \(C\) 2023[^\n]*/)?.[0]}`],
  ["Boost Software License 1.0", "Boost Software License - Version 1.0 - August 17th, 2003\n\nPermission is hereby granted, free of charge, to any person or organization\nobtaining a copy of the software and accompanying documentation covered by\nthis license (the \"Software\") to use, reproduce, display, distribute,\nexecute, and transmit the Software, and to prepare derivative works of the\nSoftware, and to permit third-parties to whom the Software is furnished to\ndo so, all subject to the following:\n\nThe copyright notices in the Software and this entire statement, including\nthe above license grant, this restriction and the following disclaimer,\nmust be included in all copies of the Software, in whole or in part, and\nall derivative works of the Software, unless such copies or derivative\nworks are solely in the form of machine-executable object code generated by\na source language processor.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT. IN NO EVENT\nSHALL THE COPYRIGHT HOLDERS OR ANYONE DISTRIBUTING THE SOFTWARE BE LIABLE\nFOR ANY DAMAGES OR OTHER LIABILITY, WHETHER IN CONTRACT, TORT OR OTHERWISE,\nARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER\nDEALINGS IN THE SOFTWARE."],
  ["zlib", "Copyright notice:\n\n (C) 1995-2026 Jean-loup Gailly and Mark Adler\n\n  This software is provided 'as-is', without any express or implied\n  warranty.  In no event will the authors be held liable for any damages\n  arising from the use of this software.\n\n  Permission is granted to anyone to use this software for any purpose,\n  including commercial applications, and to alter it and redistribute it\n  freely, subject to the following restrictions:\n\n  1. The origin of this software must not be misrepresented; you must not\n     claim that you wrote the original software. If you use this software\n     in a product, an acknowledgment in the product documentation would be\n     appreciated but is not required.\n  2. Altered source versions must be plainly marked as such, and must not be\n     misrepresented as being the original software.\n  3. This notice may not be removed or altered from any source distribution.\n\n  Jean-loup Gailly        Mark Adler\n  jloup@gzip.org          madler@alumni.caltech.edu"],
  ["libpng", "COPYRIGHT NOTICE, DISCLAIMER, and LICENSE\n=========================================\n\nPNG Reference Library License version 2\n---------------------------------------\n\n * Copyright (c) 1995-2026 The PNG Reference Library Authors.\n * Copyright (c) 2018-2026 Cosmin Truta.\n * Copyright (c) 2000-2002, 2004, 2006-2018 Glenn Randers-Pehrson.\n * Copyright (c) 1996-1997 Andreas Dilger.\n * Copyright (c) 1995-1996 Guy Eric Schalnat, Group 42, Inc.\n\nThe software is supplied \"as is\", without warranty of any kind,\nexpress or implied, including, without limitation, the warranties\nof merchantability, fitness for a particular purpose, title, and\nnon-infringement.  In no event shall the Copyright owners, or\nanyone distributing the software, be liable for any damages or\nother liability, whether in contract, tort or otherwise, arising\nfrom, out of, or in connection with the software, or the use or\nother dealings in the software, even if advised of the possibility\nof such damage.\n\nPermission is hereby granted to use, copy, modify, and distribute\nthis software, or portions hereof, for any purpose, without fee,\nsubject to the following restrictions:\n\n 1. The origin of this software must not be misrepresented; you\n    must not claim that you wrote the original software.  If you\n    use this software in a product, an acknowledgment in the product\n    documentation would be appreciated, but is not required.\n\n 2. Altered source versions must be plainly marked as such, and must\n    not be misrepresented as being the original software.\n\n 3. This Copyright notice may not be removed or altered from any\n    source or altered source distribution."],
  ["HarfBuzz", "HarfBuzz is licensed under the so-called \"Old MIT\" license.  Details follow.\nFor parts of HarfBuzz that are licensed under different licenses see individual\nfiles names COPYING in subdirectories where applicable.\n\nCopyright © 2010-2022  Google, Inc.\nCopyright © 2015-2020  Ebrahim Byagowi\nCopyright © 2019,2020  Facebook, Inc.\nCopyright © 2012,2015  Mozilla Foundation\nCopyright © 2011  Codethink Limited\nCopyright © 2008,2010  Nokia Corporation and/or its subsidiary(-ies)\nCopyright © 2009  Keith Stribley\nCopyright © 2011  Martin Hosken and SIL International\nCopyright © 2007  Chris Wilson\nCopyright © 2005,2006,2020,2021,2022,2023  Behdad Esfahbod\nCopyright © 2004,2007,2008,2009,2010,2013,2021,2022,2023  Red Hat, Inc.\nCopyright © 1998-2005  David Turner and Werner Lemberg\nCopyright © 2016  Igalia S.L.\nCopyright © 2022  Matthias Clasen\nCopyright © 2018,2021  Khaled Hosny\nCopyright © 2018,2019,2020  Adobe, Inc\nCopyright © 2013-2015  Alexei Podtelezhnikov\n\nFor full copyright notices consult the individual files in the package.\n\n\nPermission is hereby granted, without written agreement and without\nlicense or royalty fees, to use, copy, modify, and distribute this\nsoftware and its documentation for any purpose, provided that the\nabove copyright notice and the following two paragraphs appear in\nall copies of this software.\n\nIN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE TO ANY PARTY FOR\nDIRECT, INDIRECT, SPECIAL, INCIDENTAL, OR CONSEQUENTIAL DAMAGES\nARISING OUT OF THE USE OF THIS SOFTWARE AND ITS DOCUMENTATION, EVEN\nIF THE COPYRIGHT HOLDER HAS BEEN ADVISED OF THE POSSIBILITY OF SUCH\nDAMAGE.\n\nTHE COPYRIGHT HOLDER SPECIFICALLY DISCLAIMS ANY WARRANTIES, INCLUDING,\nBUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND\nFITNESS FOR A PARTICULAR PURPOSE.  THE SOFTWARE PROVIDED HEREUNDER IS\nON AN \"AS IS\" BASIS, AND THE COPYRIGHT HOLDER HAS NO OBLIGATION TO\nPROVIDE MAINTENANCE, SUPPORT, UPDATES, ENHANCEMENTS, OR MODIFICATIONS."],
].map(([name, text]) => `### ${name}\n\n${fenced(String(text))}`);

const markdown = [
  "# Open-source licences",
  "Murlan Royale is built with the software and fonts below. Each belongs to its authors and is used under its own licence.",
  "## Fonts",
  "Special Gothic, under the SIL Open Font License 1.1. Ionicons, under the MIT License, Copyright (c) 2015-present Ionic (http://ionic.io/).",
  fenced(read(path.join(ROOT, "assets", "fonts", "SpecialGothic.OFL.txt"))),
  "## Native libraries",
  NATIVE,
  fenced(pffft.slice(pffft.indexOf("/*"), pffft.indexOf("*/") + 2)),
  ...OWN,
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
