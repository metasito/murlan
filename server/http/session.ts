import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { pool } from "../store/db.ts";
import { sessionCookieSecrets } from "./bootEnv.ts";

/** What `/api/auth/*` puts on the session, and what the socket handshake reads back. */
declare module "express-session" {
  interface SessionData {
    userId?: string;
    /** Until when this session, confirmed by a link mailed to the owner, may open /admin (`requireAdmin`). */
    adminUntil?: number;
    /** This device's Expo token, so logout withdraws it without the client's help. */
    pushToken?: string;
    /** This browser's web push endpoint, for the same. */
    webPushEndpoint?: string;
  }
}

const PgSession = connectPgSimple(session);

/** Named so `legal/PRIVACY.md`'s stated cookie lifetime can be checked against it. */
export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** The store's options, named so the pruning decision below can be pinned by a test. */
export function sessionStoreOptions() {
  return {
    pool: pool(),
    tableName: "session",
    createTableIfMissing: false,
    // `rolling` is off, so the cookie expires SESSION_MAX_AGE_MS after
    // issue whatever the row says: a touch would only buy a write per read.
    disableTouch: true,
    // connect-pg-simple's own prune is one unbounded DELETE on every instance's timer.
    // Expired rows are the retention sweep's instead: batched, and on one instance
    // under its leader lock (server/game/retention.ts).
    pruneSessionInterval: false,
  } as const;
}

export function createSessionMiddleware() {
  const isProduction = process.env.NODE_ENV === "production";
  return session({
    store: new PgSession(sessionStoreOptions()),
    // An array signs with the first secret and verifies with any: that is
    // the rotation window `bootEnv.ts` resolves the previous secret into.
    secret: sessionCookieSecrets(),
    resave: false,
    saveUninitialized: false,
    proxy: isProduction,
    cookie: {
      maxAge: SESSION_MAX_AGE_MS,
      httpOnly: true,
      // Requires `app.set("trust proxy", …)` (see server/app.ts): behind the
      // host's TLS terminator Express otherwise never considers the connection
      // secure and silently refuses to send this cookie at all.
      secure: isProduction,
      // Deliberately "lax", not "none": the production web build is served from
      // the same origin as this API, and native clients do not implement
      // SameSite at all — so "lax" costs nothing and keeps the CSRF surface
      // closed (a cross-site form POST would otherwise ride the session).
      // Native sockets, which genuinely cannot carry this cookie, authenticate
      // with the single-use ticket from /api/auth/socket-ticket instead.
      sameSite: "lax",
    },
  });
}
