import { createHash } from "node:crypto";

/** One uuid per name, always the same, for a row a test refers to by name. */
export const idFor = (name: string): string =>
  createHash("sha256").update(name).digest("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, "$1-$2-$3-$4-$5");
