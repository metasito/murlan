import express from "express";
import type { Request, Response, NextFunction } from "express";
import compression from "compression";
import helmet from "helmet";
import { createServer, type Server as HttpServer } from "node:http";
import type { SocketServer as SocketIOServer } from "./socket/socketTypes.ts";
import type { TableRuntime } from "./game/tableRuntime.ts";
import { createRequestLogger } from "./http/logger.ts";
import { logger } from "./shared/logger.ts";
import { payload } from "./shared/payload.ts";
import { createSessionMiddleware } from "./http/session.ts";
import { openDatabase, watchConnectionBudget } from "./store/db.ts";
import { markBooted, mountHealth } from "./http/health.ts";
import { setupSocket } from "./socket/socket.ts";
import { ownershipConnected } from "./game/gameOwnership.ts";
import { errorHandler } from "./http/errorHandler.ts";
import { installServerErrorRecorder } from "./http/serverErrors.ts";
import { mountApi } from "./http/routes/index.ts";
import { connectRateLimits } from "./http/rateLimit.ts";
import { ensureSchema } from "./store/migrate.ts";
import { ALLOWED_METHODS, allowedOrigins, isAllowedOrigin, publicOrigin, trustProxySetting } from "./http/cors.ts";
import { checkMailConfigOnBoot } from "./http/mail.ts";
import { checkAppleConfigOnBoot } from "./http/appleTokens.ts";
import { ANSWERED_BY_SHELL, CONTENT_HASHED, isUnservedAsset } from "./http/staticPaths.ts";
import { isClientRoute } from "./http/clientRoutes.ts";
import { servePrecompressed } from "./http/precompressed.ts";
import { workerScript } from "./http/serviceWorker.ts";
import { testOnlyEnv } from "./http/testOnlyEnv.ts";
import { registerAppLinks } from "./http/appLinks.ts";
import { acceptedLocale, registerLegalPages } from "./http/legalPages.ts";
import { escapeHtml } from "./http/escapeHtml.ts";
import { joinCode } from "../lib/deepLink.ts";
import { translate, type Locale } from "../shared/i18n.ts";
import { createHash } from "node:crypto";
import * as fs from "fs";
import * as path from "path";

// Against this module, not the working directory: app.ts sits one folder below the repository
// root exactly as the bundle `server_dist/index.mjs` does, so one relative path finds legal/
// from source and from the build (tests/server/legalPages.test.ts pins the depths).
const LEGAL = new URL("../legal/", import.meta.url);

function distRoot(): string {
  return path.resolve(process.cwd(), testOnlyEnv("MURLAN_WEB_DIST") ?? "dist");
}

/**
 * Every inline <script> Expo exported, as a CSP hash. Read from the built file
 * rather than pinned as a literal: a value written down here would go stale on
 * the next export with nothing to catch it, and a script-src that no longer
 * names the bootstrap is a blank page.
 */
function inlineScriptHashes(): string[] {
  let html: string;
  try {
    html = fs.readFileSync(path.join(distRoot(), "index.html"), "utf-8");
  } catch {
    return [];
  }
  return [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => createHash("sha256").update(m[1] ?? "", "utf8").digest("base64"))
    .map((digest) => `'sha256-${digest}'`);
}

/**
 * The websocket origins the client is allowed to open, mirroring
 * `isAllowedOrigin` — a bare `ws:`/`wss:` names every host on the internet.
 */
function socketOrigins(): string[] {
  const origins = [...allowedOrigins()].map((o) => o.replace(/^https:/, "wss:"));
  if (process.env.NODE_ENV !== "production")
    origins.push("ws://localhost:*", "ws://127.0.0.1:*");
  return origins;
}

// `unsafe-inline` for styles is forced by what Expo emits: `dist/index.html`
// carries two inline <style> blocks and react-native-web injects its rules at
// runtime, neither of which a hash can cover. Its inline *scripts* are hashed
// above. `upgrade-insecure-requests` is deliberately absent — it breaks the
// http dev server.
const cspDirectives = () => ({
  "default-src": ["'self'"],
  "script-src": ["'self'", ...inlineScriptHashes()],
  "style-src": ["'self'", "'unsafe-inline'"],
  "img-src": ["'self'", "data:", "blob:"],
  "font-src": ["'self'", "data:"],
  "connect-src": ["'self'", ...socketOrigins()],
  "worker-src": ["'self'", "blob:"],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "frame-ancestors": ["'none'"],
  "form-action": ["'self'"],
});

function setupCors(app: express.Application) {
  // Only the API is asked for across origins: on a static file `Vary: Origin` splits a shared cache's one copy.
  app.use("/api", function corsHeaders(req, res, next) {
    const origin = req.header("origin");
    res.header("Vary", "Origin");
    if (origin && isAllowedOrigin(origin)) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Access-Control-Allow-Methods", ALLOWED_METHODS);
      res.header("Access-Control-Allow-Headers", "Content-Type");
      res.header("Access-Control-Allow-Credentials", "true");
    }
    if (req.method === "OPTIONS") return res.sendStatus(200);
    next();
  });
  app.use(function refuseForeignWrites(req, res, next) {
    const origin = req.header("origin");
    if (["GET", "HEAD", "OPTIONS"].includes(req.method) || isAllowedOrigin(origin)) return next();
    // `npm run play` is opened from a phone at the computer's own address, which no list names.
    if (process.env.NODE_ENV !== "production" && origin === `http://${req.header("host")}`) return next();
    res.status(403).json({ ...payload("UNAUTHORIZED") });
  });
}

/**
 * The largest body any route legitimately accepts is a maxed client-error
 * report (`ClientErrorSchema` in shared/httpSchemas.ts: ~8.7k chars, ~17 KB
 * with two-byte characters through both stacks); a maxed bug report is
 * ~2.3k chars and every auth body under 600. This limit clears that with
 * headroom, where Express's 100 KB default cleared it by an order of
 * magnitude no route needs. The socket buffer (`maxHttpBufferSize`) is a
 * separate bound for a separate protocol and is not this number.
 */
export const BODY_LIMIT_BYTES = 32 * 1024;

function setupBodyParsing(app: express.Application) {
  // JSON alone: a browser sends it across origins only after a preflight, a form with none.
  app.use(express.json({ limit: BODY_LIMIT_BYTES }));
}

/** The opening pictures `public/index.html` names by a fixed address. Not a font by its fixed name: a new build's words may need a letter the old subset lacks. */
const OPENING_ART = /\.webp$/;

/**
 * Cache-Control for one file under `dist/`. Content-hashed files get a year;
 * everything else — `index.html`, `favicon.ico`, `metadata.json` — keeps its
 * URL across deploys, so caching it long pins the client to a build that no
 * longer exists, with no recovery short of a hard refresh. The opening art names
 * no build, so an old copy is only an old picture: a day without asking.
 */
function setDistCacheControl(res: Response, filePath: string) {
  const name = path.basename(filePath);
  res.setHeader(
    "Cache-Control",
    CONTENT_HASHED.test(name)
      ? "public, max-age=31536000, immutable"
      : OPENING_ART.test(name)
        ? "public, max-age=86400, stale-while-revalidate=604800"
        : "no-cache"
  );
}

/** Longer than a proxy keeps an idle connection (60 s is the usual), or it reuses one this end is closing and answers 502. */
const KEEP_ALIVE_MS = 75_000;

/**
 * The built page, with the share card's address and its own made absolute: a crawler does not
 * resolve them against the page. Left relative where no public host is configured.
 */
function shellHtml(webIndexPath: string): string {
  const html = fs.readFileSync(webIndexPath, "utf-8");
  const origin = publicOrigin();
  return origin ? html.replace(/(<meta property="og:(?:image|url)" content=")(?=\/)/g, `$1${origin}`) : html;
}

/** The page a link to a room is previewed from. Nothing is looked up: any well-formed `code` reads the same. */
function joinShell(shell: string, code: string, locale: Locale): string {
  return shell
    .replace(/(<meta property="og:title" content=")[^"]*/, `$1${escapeHtml(translate(locale, "room.previewTitle", { code }))}`)
    .replace(/(<meta property="og:url" content="[^"]*)/, `$1join/${code}`);
}

function configureWebBuild(app: express.Application) {
  const distPath = distRoot();
  const webIndexPath = path.join(distPath, "index.html");
  const hasWebBuild = fs.existsSync(webIndexPath);

  // A search lands on the public site, never here. robots.txt still lets a crawler in: it must read this to obey it.
  app.use(function keepOutOfSearch(_req: Request, res: Response, next: NextFunction) {
    res.set("X-Robots-Tag", "noindex");
    next();
  });
  registerAppLinks(app);
  registerLegalPages(app, LEGAL);

  // scripts/build/moveSourceMaps.mjs already moves every .map out of dist/ after
  // export, so this never matches a real file — it exists so that guarantee
  // does not depend only on that script having run. A .map carries
  // sourcesContent, the original unminified source; server/http/sourceMaps.ts is
  // the only reader, from sourcemaps/, never over HTTP.
  app.use(function refuseSourceMaps(req: Request, res: Response, next: NextFunction) {
    if (req.path.endsWith(".map")) return res.status(404).end();
    next();
  });

  app.use(function refuseUnservedAssets(req: Request, res: Response, next: NextFunction) {
    if (isUnservedAsset(req.path)) return res.status(404).end();
    next();
  });

  // Unhashed source assets — a deploy can change what a given path serves,
  // so this cannot be cached as long as the content-hashed build output below.
  app.use("/assets", express.static(path.resolve(process.cwd(), "assets"), { maxAge: "1h" }));

  if (hasWebBuild) {
    app.use(servePrecompressed(distPath));
    // dist/ is a mix, so the header is decided per file rather than per mount:
    // most of it is content-hashed, and the files whose URL is a fixed name are not.
    const shell = shellHtml(webIndexPath);
    const sendShell = (res: Response, page = shell) => res.set("Cache-Control", "no-cache").type("html").send(page);
    app.get("/join/:code", (req: Request, res: Response, next: NextFunction) => {
      const code = joinCode(req.params.code);
      if (!code) return next();
      res.vary("Accept-Language");
      sendShell(res, joinShell(shell, code, acceptedLocale(req)));
    });
    app.get("/index.html", (_req: Request, res: Response) => void sendShell(res));
    const worker = workerScript(distPath, shell);
    if (worker !== null)
      app.get("/sw.js", (_req: Request, res: Response) => void res.set("Cache-Control", "no-cache").type("js").send(worker));
    app.use(express.static(distPath, { index: false, setHeaders: setDistCacheControl }));
    // Catch-all: any non-API path not matched by static files gets the shell, whose router draws
    // the screen or its own not-found page; only a path with a screen is a 200.
    app.get("*path", (req: Request, res: Response, next: NextFunction) => {
      // /admin is server-rendered and owner-only, and mountApi runs
      // after this mount — without the exclusion the SPA shell answers it, so
      // every visitor gets a 200 and the owner never sees the dashboard.
      if (req.path.startsWith("/api") || req.path === "/admin" || req.path.startsWith("/admin/")) return next();
      // Read by `loggedRequest`: the shell answering a request shaped like a
      // build file is how a deploy that lost one looks from the outside.
      (req as Request & { [ANSWERED_BY_SHELL]?: true })[ANSWERED_BY_SHELL] = true;
      if (!isClientRoute(req.path)) res.status(404);
      sendShell(res);
    });
    logger.info("Serving Expo web build from dist/");
  } else {
    app.get("/", (_req: Request, res: Response) => {
      res.status(503).type("text/plain").send("The web build is missing: run `npm run expo:web:build`.");
    });
    logger.warn({ distPath }, "No web build found — / answers 503");
  }
}

export const __testables = { cspDirectives, configureWebBuild, setupCors, setupBodyParsing };

export interface CreatedApp {
  app: express.Express;
  server: HttpServer;
  io: SocketIOServer;
  rt: TableRuntime;
}

/**
 * Builds the full Express + Socket.io app — middleware, CORS, sessions,
 * routes, sockets, error handler — but does not bind a port or install
 * process shutdown handlers. `server/index.ts` owns both of those (the
 * production run path), so this factory can also be called directly by the
 * integration test harness (`tests/helpers/testServer.ts`) to boot the real
 * server against a throwaway database schema without ever listening on the
 * real PORT.
 */
export async function createApp(): Promise<CreatedApp> {
  openDatabase();
  connectRateLimits();
  installServerErrorRecorder();
  const app = express();

  // The hop count is the host's (deploy/runtime.json). Without this the secure
  // session cookie is never sent in production and express-rate-limit buckets
  // every user under the proxy's IP — one attacker locks out every login.
  app.set("trust proxy", trustProxySetting());

  const applySecurityHeaders = helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: cspDirectives(),
    },
    crossOriginEmbedderPolicy: false,
    // Helmet's own `no-referrer` makes a browser send `Origin: null` with the admin page's forms.
    referrerPolicy: { policy: "same-origin" },
  });
  app.use(function securityHeaders(req, res, next) {
    applySecurityHeaders(req, res, next);
  });

  app.use(createRequestLogger());

  setupCors(app);
  setupBodyParsing(app);

  // Before every response-generating handler — the static asset mounts and
  // mountApi's API responses both need to pass through this to be
  // compressed. Socket.io is unaffected regardless of position here: it
  // attaches to the raw http.Server, not the Express middleware chain.
  app.use(compression());

  // Before the session middleware, which reads `session` on the very first
  // request that carries a cookie — and before any route touches a table.
  // The budget check only reads pool and server settings, so it runs beside
  // the schema rather than after it; both still finish before anything listens.
  await Promise.all([ensureSchema(), watchConnectionBudget(ownershipConnected)]);
  checkMailConfigOnBoot();
  checkAppleConfigOnBoot();

  // The only paths that carry the session, beside the socket handshake below:
  // a static file, the probes and the SPA shell never ask who is signed in, and
  // each read of the session is a query.
  const sessionMiddleware = createSessionMiddleware();
  app.use(["/api", "/admin"], sessionMiddleware);

  // Unauthenticated, and scheduled probes are not the only readers: the
  // deployed commit and the environment name are `GET /api/admin/version`.
  mountHealth(app);

  configureWebBuild(app);

  mountApi(app);
  const server = createServer({ keepAliveTimeout: KEEP_ALIVE_MS }, app);

  const { io, rt } = setupSocket(server, sessionMiddleware);

  app.use(errorHandler);

  markBooted();
  return { app, server, io, rt };
}
