// What a simulator's app finds on the phone when it starts: its AsyncStorage document and its session cookie.
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

/** AsyncStorage's iOS module keeps a value longer than this in a file of its own, named by the key's MD5. */
const INLINE_MAX = 1024;

export function writeAsyncStorage(container: string, bundleId: string, entries: Record<string, string>): void {
  const dir = path.join(container, "Library", "Application Support", bundleId, "RCTAsyncLocalStorage_V1");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const manifest: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(entries)) {
    const inline = value.length <= INLINE_MAX;
    manifest[key] = inline ? value : null;
    if (!inline) writeFileSync(path.join(dir, createHash("md5").update(key).digest("hex")), value);
  }
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
}

const MAC_EPOCH_S = 978_307_200;
const HTTP_ONLY = 4;
const COOKIE_HEADER = 56;
const PAGE_HEADER = Buffer.from([0, 0, 1, 0]);
const FILE_FOOTER = Buffer.from("071720050000004b", "hex");

/** One cookie in Apple's `Cookies.binarycookies` format. */
export function binaryCookie(c: { domain: string; name: string; value: string; expiresAt: number }): Buffer {
  const text = (s: string) => Buffer.from(`${s}\0`, "utf8");
  const strings = [text(c.domain), text(c.name), text("/"), text(c.value)];
  const offsets = strings.map((_, i) => COOKIE_HEADER + strings.slice(0, i).reduce((n, s) => n + s.length, 0));
  const size = COOKIE_HEADER + strings.reduce((n, s) => n + s.length, 0);
  const header = Buffer.alloc(COOKIE_HEADER);
  header.writeUInt32LE(size, 0);
  header.writeUInt32LE(HTTP_ONLY, 8);
  offsets.forEach((offset, i) => header.writeUInt32LE(offset, 16 + i * 4));
  header.writeDoubleLE(c.expiresAt / 1000 - MAC_EPOCH_S, 40);
  header.writeDoubleLE(Date.now() / 1000 - MAC_EPOCH_S, 48);
  const cookie = Buffer.concat([header, ...strings]);

  const pageHead = Buffer.alloc(16);
  PAGE_HEADER.copy(pageHead);
  pageHead.writeUInt32LE(1, 4);
  pageHead.writeUInt32LE(16, 8);
  const page = Buffer.concat([pageHead, cookie]);
  let checksum = 0;
  for (let i = 0; i < page.length; i += 4) checksum += page[i];

  const head = Buffer.alloc(12);
  head.write("cook", 0, "latin1");
  head.writeUInt32BE(1, 4);
  head.writeUInt32BE(page.length, 8);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(checksum, 0);
  return Buffer.concat([head, page, sum, FILE_FOOTER]);
}

/** The one cookie the app starts with, or none. */
export function writeCookie(container: string, bundleId: string, cookie: Parameters<typeof binaryCookie>[0] | null): void {
  const file = path.join(container, "Library", "Cookies", `${bundleId}.binarycookies`);
  rmSync(file, { force: true });
  if (!cookie) return;
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, binaryCookie(cookie));
}
