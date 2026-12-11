import fs from "node:fs";
import path from "node:path";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { CONTENT_HASHED } from "./staticPaths.ts";

const ENCODINGS = [
  { name: "br", ext: ".br" },
  { name: "gzip", ext: ".gz" },
] as const;

/** The encodings `Accept-Encoding` allows: named, and not refused with `q=0`. */
function accepted(header: string): Set<string> {
  const out = new Set<string>();
  for (const part of header.split(",")) {
    const [name, ...params] = part.trim().toLowerCase().split(";");
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    if (name && !(q && Number(q.slice(2)) === 0)) out.add(name);
  }
  return out;
}

/**
 * Answers a content-hashed file from the `.br` / `.gz` that `scripts/precompressDist.mjs`
 * wrote beside it, so nothing is compressed per request. `compression()` leaves a
 * response that already has a Content-Encoding alone. No sibling, or no accepted
 * encoding, passes the request on untouched.
 */
export function servePrecompressed(distPath: string): RequestHandler {
  const root = path.resolve(distPath);
  return (req: Request, res: Response, next: NextFunction) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || !CONTENT_HASHED.test(path.posix.basename(req.path))) return next();
    res.vary("Accept-Encoding");
    const allowed = accepted(String(req.headers["accept-encoding"] ?? ""));
    const file = path.resolve(root, `.${req.path}`);
    if (!file.startsWith(root + path.sep)) return next();
    for (const { name, ext } of ENCODINGS) {
      if (!allowed.has(name) || !fs.existsSync(file + ext)) continue;
      res.type(path.extname(req.path));
      res.setHeader("Content-Encoding", name);
      req.url = `${req.path}${ext}${req.url.slice(req.path.length)}`;
      break;
    }
    next();
  };
}
