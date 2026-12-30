import path from "node:path";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ENCODING_SUFFIX, pickEncoding } from "./negotiate.ts";
import { CONTENT_HASHED } from "./staticPaths.ts";

/**
 * Answers a content-hashed file from the `.br` / `.gz` that `scripts/build/precompressDist.mjs` wrote
 * beside it, so nothing is compressed per request. The encoding headers ride on the file send
 * itself, so they exist only when that file is what was sent; every other outcome falls through
 * to `express.static` with no header changed. `compression()` leaves an encoded response alone.
 */
export function servePrecompressed(distPath: string): RequestHandler {
  return function precompressed(req: Request, res: Response, next: NextFunction) {
    if ((req.method !== "GET" && req.method !== "HEAD") || !CONTENT_HASHED.test(path.posix.basename(req.path))) return next();
    res.vary("Accept-Encoding");
    const encoding = pickEncoding(req);
    if (!encoding) return next();
    let rel: string;
    try {
      rel = decodeURIComponent(req.path);
    } catch {
      return next();
    }
    const hadType = res.getHeader("Content-Type");
    const type = res.type(path.extname(rel)).get("Content-Type");
    if (hadType === undefined) res.removeHeader("Content-Type");
    else res.setHeader("Content-Type", hadType);
    res.sendFile(
      rel + ENCODING_SUFFIX[encoding],
      {
        root: distPath,
        headers: {
          "Content-Encoding": encoding,
          "Content-Type": type,
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      },
      (err) => {
        if (err && !res.headersSent) next();
      }
    );
  };
}
