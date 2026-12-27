import type { AddressInfo } from "node:net";
import { logger } from "./shared/logger.ts";
import { createApp } from "./app.ts";
import { shutdown } from "./http/shutdown.ts";
import { installProcessGuards } from "./socket/socketSafety.ts";
import { checkBootEnv } from "./http/bootEnv.ts";
import { checkClusterPeakEnv } from "./store/clusterPeak.ts";
import { adapterUp } from "./socket/socketAdapter.ts";

// Below the imports because that is where it runs: ESM evaluates every import
// above before any statement here, so hoisting this to the top of the file
// would buy nothing and only read as a guarantee it cannot give.
checkBootEnv();
checkClusterPeakEnv();

// This file's sole job is binding the real PORT and installing process
// shutdown handlers for the production run path. Everything else — middleware,
// routes, sockets — lives in the `createApp()` factory in `./app.ts` so
// the integration test harness can boot the identical app on an ephemeral
// port against a throwaway database schema, without going through this
// file's listen()/SIGTERM/SIGINT wiring at all.
(async () => {
  const { server, io, rt } = await createApp();

  const port = parseInt(process.env.PORT || "5000", 10);
  server.listen({ port, host: "0.0.0.0" }, () => {
    const bound = (server.address() as AddressInfo).port;
    logger.info(`express server serving on port ${bound}`);
    // The bound port, not PORT, once the adapter is reading: a supervisor booting on PORT=0 waits on this line.
    void adapterUp.then(() => logger.info(`express server ready on port ${bound}`));
  });

  process.on("SIGTERM", () => void shutdown("SIGTERM", { io, server, tables: rt }));
  process.on("SIGINT", () => void shutdown("SIGINT", { io, server, tables: rt }));

  // After the app is up, so a failure during construction — `ensureSchema`
  // above all, which refuses to start on a schema it knows is wrong — reaches
  // the .catch below and exits, rather than being swallowed as an unhandled
  // rejection by the guard meant for the running server.
  installProcessGuards();
})().catch((err) => {
  logger.fatal({ err }, "Server failed to start");
  process.exit(1);
});
