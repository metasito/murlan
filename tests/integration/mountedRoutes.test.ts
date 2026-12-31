// tests/server/routesAuthenticated.test.ts walks the API alone; this walks the app as
// createApp() builds it, so a route mounted outside the API's files is seen too.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { mountedRoutes } from "../helpers/mountedRoutes.ts";
import { HTTP } from "../../shared/http.ts";
import { LEGAL_PAGES } from "../../shared/legalPages.ts";

/** Every route outside the player API, each answered on purpose without the contract, under what guards it. */
const NON_API = new Set([
  // Open: the uptime check and the host ask, and neither signs in.
  "GET /health",
  "GET /health/live",
  "GET /health/ready",
  // A bearer token (tests/integration/health.test.ts).
  "GET /metrics",
  // Open: files anybody may read.
  "GET /.well-known/apple-app-site-association",
  "GET /.well-known/assetlinks.json",
  ...Object.values(LEGAL_PAGES).map((path) => `GET ${path}`),
  // `requireAdmin`, and `adminLimiter` on the writes.
  "GET /admin",
  "POST /admin/link",
  "GET /admin/enter",
  "POST /admin/users/:userId/suspend",
  "POST /admin/users/:userId/restore",
  "POST /admin/users/:userId/reset-name",
  "GET /api/admin/version",
  // Open: the web app itself. configureWebBuild mounts one or the other, as dist/ exists or not.
  "GET *path",
  "GET /",
  "GET /index.html",
  // The same page, with an invite's own link preview.
  "GET /join/:code",
]);

/** Every `app.use` middleware createApp mounts, by function name; each passes a request on or answers only its own concern. */
const PASS_THROUGH = new Set([
  "securityHeaders",
  // Adds X-Robots-Tag and passes everything on.
  "keepOutOfSearch",
  // pino-http's request logger.
  "result",
  "corsHeaders",
  // Answers 403 only to a write another origin's page sends.
  "refuseForeignWrites",
  "jsonParser",
  "compression",
  "session",
  "refuseSourceMaps",
  // Answers 404 only for the assets web never fetches (server/http/staticPaths.ts).
  "refuseUnservedAssets",
  "precompressed",
  "serveStatic",
  "errorHandler",
]);

let server: TestServer;
before(async () => { if (hasDatabase()) server = await startTestServer(); });
after(async () => { if (server) await server.stop(); });

describe("the live app's routes", { skip: hasDatabase() ? false : skipMessage() }, () => {
  test("every route is the contract's or in the explicit non-API list, and /health was seen", () => {
    const routes = mountedRoutes(server.app, PASS_THROUGH).map((m) => m.route);
    const contract = new Set(Object.keys(HTTP));

    assert.ok(routes.includes("GET /health"), "the walk never saw /health — it is not reading the live app");
    assert.deepEqual(routes.filter((r) => !contract.has(r) && !NON_API.has(r)), [], "a route in neither list");
    assert.deepEqual([...contract].filter((r) => !routes.includes(r)), [], "a contract route the app never mounted");
  });
});
