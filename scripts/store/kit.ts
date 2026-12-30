// What App Store Connect or Google Play refuses, or a reader would trip on, in store/, read from the files.
// Limits: Apple's "Platform version information" and "Screenshot specifications", read 2026-12-29.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const LISTED = ["en-US", "en-GB", "it"] as const;

interface Limit {
  max: number;
  min?: number;
  unit: "characters" | "bytes";
}
const TEXTS: Record<string, Limit> = {
  name: { min: 2, max: 30, unit: "characters" },
  subtitle: { max: 30, unit: "characters" },
  keywords: { max: 100, unit: "bytes" },
  promotional_text: { max: 170, unit: "characters" },
  description: { max: 4000, unit: "characters" },
};
const URLS = ["support_url", "marketing_url", "privacy_url"];
/** Google Play's Data safety form asks for it (store/play-console.md); no metadata file holds it. */
const DELETE_ACCOUNT_URL = "https://murlanroyale.com/delete-account/";
const SHARED: Record<string, Limit> = {
  copyright: { max: 200, unit: "characters" },
  primary_category: { max: 60, unit: "characters" },
  primary_first_sub_category: { max: 60, unit: "characters" },
  primary_second_sub_category: { max: 60, unit: "characters" },
  "review_information/notes": { max: 4000, unit: "bytes" },
};
/** What `fastlane deliver` would also read from here, and a public repository must never hold. */
const PRIVATE = ["demo_user", "demo_password", "first_name", "last_name", "phone_number", "email_address"];
const KEYWORD_MIN = 3;

/** The first line of the site's generated README, which marks a folder as the site. */
export const SITE_MARK = "# Murlan Royale: public site";

/** Why `store:site` must not write into `out`, or null: it overwrites what it finds there. */
export function siteFolderProblem(root: string, out: string): string | null {
  const within = (from: string, to: string) => path.relative(from, to).split(path.sep)[0] !== "..";
  if (within(root, out) || within(out, root)) return `${out} holds or is inside this repository: the site is a repository of its own`;
  if (!existsSync(out) || readdirSync(out).every((f) => f === ".git")) return null;
  const readme = path.join(out, "README.md");
  if (existsSync(readme) && readFileSync(readme, "utf8").startsWith(SITE_MARK)) return null;
  return `${out} is not empty and is not the site's folder`;
}

/** Landscape pixels, per display class, and which languages need the class. */
const PICTURES: Record<string, { w: number; h: number; folder: string; langs: readonly string[] }> = {
  large: { w: 2868, h: 1320, folder: "iphone", langs: ["en-US", "it", "sq"] },
  medium: { w: 2622, h: 1206, folder: "iphone", langs: ["en-US", "it"] },
  pad: { w: 2752, h: 2064, folder: "ipad", langs: ["en-US", "it"] },
};
const PICTURES_MAX = 10;

/** Google Play's listings: the App Store language each takes its name and description from, and that of its captions. */
export const PLAY_LANGS = {
  "en-US": { texts: "metadata/en-US", captions: "en-US" },
  "it-IT": { texts: "metadata/it", captions: "it" },
  sq: { texts: "sq", captions: "sq" },
} as const;
/** The kit's own Play pictures: https://support.google.com/googleplay/android-developer/answer/9866151, read 2026-12-30. */
export const PLAY = {
  icon: { w: 512, h: 512 },
  feature: { w: 1024, h: 500 },
  screenshot: { w: 1920, h: 1080 },
} as const;
const PLAY_ICON_MAX_BYTES = 1024 * 1024;
const PLAY_SHOT_MAX_BYTES = 8 * 1024 * 1024;
/** Play takes two; a tablet's listing asks for four. */
const PLAY_SHOTS = { min: 4, max: 8 };
/** The App Store pictures Play is given, and the sides it takes there. `ratio` is the most a long side may be of the short one. */
const PLAY_SHARED = {
  large: { min: 320, max: 3840, ratio: 2.3 },
  pad: { min: 1080, max: 3840, ratio: 2.3 },
} as const;
const PLAY_ALT_MAX = 140;
const PLAY_TEXTS = { name: 30, short_description: 80, description: 4000, release_notes: 500 } as const;

const PLACEHOLDER = /REPLACE_WITH|\bTODO\b|\bTBD\b|\bFIXME\b|\[OWNER|\{\{|lorem ipsum|example\.(?:com|org)|your-/i;
/** Guideline 2.3.10: no other mobile platform in an App Store listing. */
const OTHER_STORES = /\bandroid\b|google play|play store/i;

/** The descriptions are both stores' own, so neither names the other's devices. */
const APPLE = /\b(?:iphone|ipad|ios)\b|app store/i;

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Pixels of a JPEG or a PNG, and whether it carries an alpha channel; null for anything else. */
export function pictureOf(file: Buffer): { w: number; h: number; alpha: boolean } | null {
  if (file.length > 26 && file.subarray(1, 4).toString("latin1") === "PNG") {
    return { w: file.readUInt32BE(16), h: file.readUInt32BE(20), alpha: file[25] === 4 || file[25] === 6 };
  }
  if (file.length < 4 || file.readUInt16BE(0) !== 0xffd8) return null;
  for (let at = 2; at + 9 < file.length && file[at] === 0xff; at += 2 + file.readUInt16BE(at + 2)) {
    const marker = file[at + 1];
    const frame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (frame) return { w: file.readUInt16BE(at + 7), h: file.readUInt16BE(at + 5), alpha: false };
  }
  return null;
}

/** Every address the listing names, for a caller that wants to open them. */
export function urlsOf(kit: string): string[] {
  const read = LISTED.flatMap((lang) => URLS.map((field) => path.join(kit, "metadata", lang, `${field}.txt`)));
  return [...new Set(read.filter((f) => existsSync(f)).map((f) => readFileSync(f, "utf8").trim())), DELETE_ACCOUNT_URL];
}

/** What Google Play's listing would refuse, from play/ and the texts it shares with the App Store. `names` are the pictures'. */
function playProblems(kit: string, names: readonly string[]): string[] {
  const found: string[] = [];
  const picture = (file: string, { w, h }: { w: number; h: number }, max: number, alpha: boolean) => {
    const at = path.join(kit, file);
    if (!existsSync(at)) return void found.push(`${file} is missing`);
    const bytes = readFileSync(at);
    const read = pictureOf(bytes);
    if (!read) found.push(`${file} is neither a JPEG nor a PNG`);
    else if (read.w !== w || read.h !== h) found.push(`${file} is ${read.w} x ${read.h}, not ${w} x ${h}`);
    else if (read.alpha !== alpha) found.push(`${file} has ${alpha ? "no" : "an"} alpha channel`);
    if (bytes.length > max) found.push(`${file} is ${bytes.length} bytes, and Google Play takes ${max}`);
  };
  const altFile = path.join(kit, "play/alt.json");
  const alt = existsSync(altFile) ? (JSON.parse(readFileSync(altFile, "utf8")) as Record<string, Record<string, string>>) : {};
  picture("play/icon.png", PLAY.icon, PLAY_ICON_MAX_BYTES, true);
  if (names.length < PLAY_SHOTS.min || names.length > PLAY_SHOTS.max) found.push(`${names.length} pictures a language, and Google Play takes ${PLAY_SHOTS.min} to ${PLAY_SHOTS.max}`);
  for (const [lang, { texts, captions }] of Object.entries(PLAY_LANGS)) {
    for (const [field, max] of Object.entries(PLAY_TEXTS)) {
      const file = `${field === "name" || field === "description" ? texts : `play/${lang}`}/${field}.txt`;
      const at = path.join(kit, file);
      const value = existsSync(at) ? readFileSync(at, "utf8").trim() : "";
      const size = [...value].length;
      const left = PLACEHOLDER.exec(value);
      const other = APPLE.exec(value);
      if (size === 0) found.push(`${file} is missing or empty`);
      if (size > max) found.push(`${file} is ${size} characters, and Google Play takes ${max}`);
      if (left) found.push(`${file} still holds a placeholder: ${left[0]}`);
      if (other) found.push(`${file} names another platform: ${other[0]}`);
    }
    for (const [size, sides] of Object.entries(PLAY_SHARED)) {
      const { folder, langs } = PICTURES[size];
      if (!langs.includes(captions)) continue;
      for (const name of names) {
        const file = `screenshots/${captions}/${folder}/${size}-${name}.jpg`;
        const at = path.join(kit, file);
        // Missing, not a picture or with alpha: kitProblems says so of the same file.
        const bytes = existsSync(at) ? readFileSync(at) : null;
        const read = bytes && pictureOf(bytes);
        if (!read) continue;
        const [short, long] = [Math.min(read.w, read.h), Math.max(read.w, read.h)];
        if (short < sides.min || long > sides.max || long > short * sides.ratio) found.push(`${file} is ${read.w} x ${read.h}, and Google Play takes sides of ${sides.min} to ${sides.max}, the long one at most ${sides.ratio} times the short`);
        if (bytes.length > PLAY_SHOT_MAX_BYTES) found.push(`${file} is ${bytes.length} bytes, and Google Play takes ${PLAY_SHOT_MAX_BYTES}`);
      }
    }
    picture(`play/${lang}/feature-graphic.jpg`, PLAY.feature, PLAY_SHOT_MAX_BYTES, false);
    for (const device of ["phone", "tablet"]) {
      const dir = `play/${lang}/${device}`;
      for (const name of names) picture(`${dir}/${name}.jpg`, PLAY.screenshot, PLAY_SHOT_MAX_BYTES, false);
      const there = existsSync(path.join(kit, dir)) ? readdirSync(path.join(kit, dir)) : [];
      for (const file of there.filter((f) => !names.includes(f.replace(/\.jpg$/, "")))) found.push(`${dir}/${file} has no title in captions.json`);
    }
    for (const name of ["feature-graphic", ...names]) {
      const size = [...(alt[name]?.[lang] ?? "")].length;
      if (size === 0 || size > PLAY_ALT_MAX) found.push(`play/alt.json describes ${name} in ${lang} with ${size} characters, and Google Play takes 1 to ${PLAY_ALT_MAX}`);
    }
  }
  return found;
}

export function kitProblems(kit: string): string[] {
  const found: string[] = [];
  const text = (file: string): string | null => {
    const at = path.join(kit, "metadata", `${file}.txt`);
    if (!existsSync(at)) {
      found.push(`${file}.txt is missing`);
      return null;
    }
    const value = readFileSync(at, "utf8").trim();
    if (value === "") found.push(`${file}.txt is empty`);
    const left = PLACEHOLDER.exec(value);
    if (left) found.push(`${file}.txt still holds a placeholder: ${left[0]}`);
    return value;
  };
  const measured = (file: string, { max, min = 1, unit }: Limit): string | null => {
    const value = text(file);
    if (!value) return value;
    const size = unit === "bytes" ? Buffer.byteLength(value) : [...value].length;
    if (size > max || size < min) found.push(`${file}.txt is ${size} ${unit}, and App Store Connect takes ${min} to ${max}`);
    return value;
  };

  for (const lang of LISTED) {
    const read = Object.fromEntries(Object.entries(TEXTS).map(([field, limit]) => [field, measured(`${lang}/${field}`, limit)]));
    for (const [field, value] of Object.entries(read)) {
      const other = value && OTHER_STORES.exec(value);
      if (other) found.push(`${lang}/${field}.txt names another platform: ${other[0]}`);
    }
    const keywords = read.keywords?.split(",") ?? [];
    const said = new Set([...words(read.name ?? ""), ...words(read.subtitle ?? "")]);
    const met = new Set<string>();
    for (const keyword of keywords) {
      if (keyword !== keyword.trim()) found.push(`${lang}/keywords.txt has a space beside a comma: "${keyword}"`);
      if ([...keyword.trim()].length < KEYWORD_MIN) found.push(`${lang}/keywords.txt has a keyword shorter than ${KEYWORD_MIN}: "${keyword}"`);
      for (const word of words(keyword)) {
        if (said.has(word)) found.push(`${lang}/keywords.txt repeats a word of the name or subtitle: ${word}`);
        if (met.has(word)) found.push(`${lang}/keywords.txt has a word twice: ${word}`);
        met.add(word);
      }
    }
    for (const field of URLS) {
      const value = text(`${lang}/${field}`);
      if (value && !PLACEHOLDER.test(value) && (!URL.canParse(value) || new URL(value).protocol !== "https:")) {
        found.push(`${lang}/${field}.txt is not an https address: ${value}`);
      }
    }
    if (existsSync(path.join(kit, "metadata", lang, "release_notes.txt"))) {
      found.push(`${lang}/release_notes.txt: App Store Connect takes no "What's New" for a first version`);
    }
  }
  for (const [file, limit] of Object.entries(SHARED)) measured(file, limit);
  // The Albanian texts and the site's own words are published by store:site, so they are read too.
  const published = [...["promotional_text", "subtitle"].map((f) => `sq/${f}.txt`), ...["en", "it", "sq"].flatMap((l) => [`../website/${l}/support.md`, `../website/${l}/delete-account.md`, `../website/${l}/home.json`])];
  for (const file of published) {
    const at = path.join(kit, file);
    const value = existsSync(at) ? readFileSync(at, "utf8").trim() : "";
    const left = PLACEHOLDER.exec(value);
    if (value === "") found.push(`${file} is missing or empty`);
    else if (left) found.push(`${file} still holds a placeholder: ${left[0]}`);
  }
  for (const file of PRIVATE) {
    if (existsSync(path.join(kit, "metadata/review_information", `${file}.txt`))) {
      found.push(`review_information/${file}.txt is private: type it into App Store Connect, this repository is public`);
    }
  }

  const shots = path.join(kit, "screenshots");
  const captionsFile = path.join(shots, "captions.json");
  if (!existsSync(captionsFile)) return [...found, "screenshots/captions.json is missing"];
  const captions = JSON.parse(readFileSync(captionsFile, "utf8")) as Record<string, Record<string, { kicker?: string; title?: string }>>;
  const names = Object.keys(captions);
  if (names.length < 1 || names.length > PICTURES_MAX) found.push(`${names.length} pictures a language, and App Store Connect takes 1 to ${PICTURES_MAX}`);
  for (const name of names) {
    for (const lang of PICTURES.large.langs) {
      for (const part of ["kicker", "title"] as const) if (!captions[name][lang]?.[part]) found.push(`captions.json has no ${lang} ${part} for ${name}`);
    }
  }
  for (const [size, { w, h, folder, langs }] of Object.entries(PICTURES)) {
    for (const lang of langs) {
      const dir = `screenshots/${lang}/${folder}`;
      const wanted = names.map((name) => `${size}-${name}.jpg`);
      const there = existsSync(path.join(kit, dir)) ? readdirSync(path.join(kit, dir)).filter((f) => f.startsWith(`${size}-`)) : [];
      for (const file of there.filter((f) => !wanted.includes(f))) found.push(`${dir}/${file} has no title in captions.json`);
      for (const file of wanted) {
        if (!there.includes(file)) {
          found.push(`${dir}/${file} is missing`);
          continue;
        }
        const picture = pictureOf(readFileSync(path.join(kit, dir, file)));
        if (!picture) found.push(`${dir}/${file} is neither a JPEG nor a PNG`);
        else if (picture.w !== w || picture.h !== h) found.push(`${dir}/${file} is ${picture.w} x ${picture.h}, not ${w} x ${h}`);
        else if (picture.alpha) found.push(`${dir}/${file} has an alpha channel`);
      }
    }
  }
  return [...found, ...playProblems(kit, names)];
}
