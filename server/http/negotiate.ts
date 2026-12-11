import type { Request } from "express";

/** The encodings served from a file made once, with the suffix that file carries. Order is preference. */
export const ENCODING_SUFFIX = { br: ".br", gzip: ".gz" } as const;
export type Encoding = keyof typeof ENCODING_SUFFIX;

/** The best encoding `Accept-Encoding` allows, or none. */
export function pickEncoding(req: Request): Encoding | undefined {
  // One at a time: given several, `acceptsEncodings` picks by the client's order, and browsers list gzip before br.
  return (Object.keys(ENCODING_SUFFIX) as Encoding[]).find((e) => req.acceptsEncodings(e) === e);
}
