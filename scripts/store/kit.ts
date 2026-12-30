// What App Store Connect refuses or a reader would trip on in docs/app-store/, read from the files.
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

const PLACEHOLDER = /REPLACE_WITH|\bTODO\b|\bTBD\b|\bFIXME\b|\[OWNER|\{\{|lorem ipsum|example\.(?:com|org)|your-/i;
/** Guideline 2.3.10: no other mobile platform in an App Store listing. */
const OTHER_STORES = /\bandroid\b|google play|play store/i;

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
  return [...new Set(read.filter((f) => existsSync(f)).map((f) => readFileSync(f, "utf8").trim()))];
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
  const published = [...["description", "promotional_text", "subtitle"].map((f) => `sq/${f}.txt`), ...["en", "it", "sq"].flatMap((l) => [`site/${l}/support.md`, `site/${l}/delete-account.md`, `site/${l}/home.json`])];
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
  return found;
}
