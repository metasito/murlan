import type { Request, Response, NextFunction } from "express";
import { logger } from "../shared/logger.ts";
import { payload } from "../shared/payload.ts";
import { markPasswordHashShed, PasswordHashQueueFullError } from "./passwordHash.ts";

export const errorHandler = (err: unknown, req: Request, res: Response, next: NextFunction): void => {
  // Shed at the hashing queue bound after the route gate let it through:
  // the same 429 the gate answers, never a 500 for overload.
  if (err instanceof PasswordHashQueueFullError) {
    if (res.writableEnded) return;
    if (res.headersSent) return next(err);
    (req.log ?? logger).warn({ status: 429 }, "Request shed at the password hashing queue");
    // Marked so the limiters this request already counted against refund it.
    markPasswordHashShed(res);
    res
      .status(429)
      .set("Retry-After", String(err.retryAfterSeconds))
      .json(payload("RATE_LIMITED"));
    return;
  }
  const error = err as {
    status?: number;
    statusCode?: number;
    type?: string;
  };
  const status = error.status || error.statusCode || 500;
  const log = req.log ?? logger;
  // `error` and above is kept in server_errors, and anyone can send a request that is refused here:
  // no limiter has run yet. `type` is http-errors' own fixed word, never the caller's text.
  if (status < 500) log.warn({ status, type: error.type }, "Request refused");
  else log.error({ err }, "Internal Server Error");
  // Delegating destroys the socket, which a finished response does not
  // deserve: express-session saves after `res.end`, so a store failing
  // there would drop a connection the client is still pooling.
  if (res.writableEnded) return;
  if (res.headersSent) return next(err);
  // The thrown message never reaches the body: a 5xx's is whatever internal
  // thing threw, and has leaked Postgres errors naming tables and columns
  // straight into the UI.
  res
    .status(status)
    .json(
      payload(
        status >= 500
          ? "INTERNAL_SERVER_ERROR"
          : error.type === "entity.too.large"
            ? "PAYLOAD_TOO_LARGE"
            : "INVALID_PAYLOAD"
      )
    );
};
