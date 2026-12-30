import { routeLimiter } from "../rateLimit.ts";
import { payload } from "../../shared/payload.ts";

/**
 * Every signed-in read of the database, and the one-row tutorial mark, spends one budget per account. Far above
 * what the screens ask for, since a refused read is an empty screen.
 */
export const readLimiter = routeLimiter({
  name: "read",
  windowMs: 60 * 1000,
  defaultMax: 240,
  keyBy: "session",
  message: payload("RATE_LIMITED"),
});
