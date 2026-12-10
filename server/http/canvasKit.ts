import type express from "express";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { CANVASKIT_URL, CANVASKIT_VERSION } from "../../lib/canvaskit.ts";

const SKIA_PACKAGE = createRequire(import.meta.url).resolve("@shopify/react-native-skia/package.json");
const YEAR_S = 31_536_000;

/**
 * The full build skia itself resolves, which Metro bundles skia's loader from; the copy hoisted to the
 * root can be another version. Throws unless it is the version CANVASKIT_URL names, because that URL is
 * cached as immutable.
 */
export function canvasKitDir(skiaPackageJson = SKIA_PACKAGE): string {
  const dir = path.dirname(createRequire(skiaPackageJson).resolve("canvaskit-wasm/bin/full/canvaskit.wasm"));
  const { version } = JSON.parse(readFileSync(path.join(dir, "..", "..", "package.json"), "utf8")) as { version: string };
  if (version !== CANVASKIT_VERSION)
    throw new Error(`canvaskit-wasm ${version} is installed for skia, but CANVASKIT_URL names ${CANVASKIT_VERSION}`);
  return dir;
}

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

export type Encoders = Partial<Record<string, (raw: Buffer) => Promise<Buffer>>>;

const ENCODERS: Encoders = {
  br: (raw) => brotli(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }),
  gzip: (raw) => gzip(raw, { level: 9 }),
};

/** Serves the wasm compressed once per encoding, on first request, rather than by `compression()` on every one. */
export function mountCanvasKit(app: express.Application, dir = canvasKitDir(), encoders = ENCODERS): void {
  let read: Buffer | undefined;
  const raw = () => (read ??= readFileSync(path.join(dir, "canvaskit.wasm")));
  const encoded: Partial<Record<string, () => Promise<Buffer>>> = Object.fromEntries(
    Object.entries(encoders).map(([name, encode]) => [name, () => encode!(raw())])
  );
  const cache = new Map<string, Promise<Buffer>>();
  app.get(`${CANVASKIT_URL}canvaskit.wasm`, async (req, res, next) => {
    try {
      // One at a time: given several, `acceptsEncodings` picks by the client's order, and browsers list gzip before br.
      const encoding = ["br", "gzip"].find((e) => req.acceptsEncodings(e) === e) ?? "identity";
      const make = encoded[encoding];
      const cached = (): Promise<Buffer> => {
        const made = make!().catch((err: unknown) => {
          cache.delete(encoding);
          throw err;
        });
        cache.set(encoding, made);
        return made;
      };
      const body = make ? await (cache.get(encoding) ?? cached()) : raw();
      res.vary("Accept-Encoding");
      res.set({ "Content-Type": "application/wasm", "Cache-Control": `public, max-age=${YEAR_S}, immutable` });
      if (make) res.set("Content-Encoding", encoding);
      res.send(body);
    } catch (err) {
      next(err);
    }
  });
}
