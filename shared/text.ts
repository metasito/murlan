import { z } from "zod";

/** Any string a client sends: Postgres refuses a NUL in `text`, so one let through is a 500. */
export const text = () => z.string().refine((value) => !value.includes("\0"), { message: "NUL" });

/**
 * A row's id, for every one a client sends: a `uuid` column raises 22P02 on any other text. Lower
 * case only: Postgres also matches one in upper case, which no `===` on an id does.
 */
export const rowId = () => z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
