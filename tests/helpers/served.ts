import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import compression from "compression";
import express from "express";
import { __testables } from "../../server/app.ts";

export interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

/** `handler` on a free port. `close` must be awaited, or node:test holds the port and never exits. */
export async function served(handler: http.RequestListener) {
  const server = http.createServer(handler).listen(0);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return {
    server,
    port,
    url: `http://127.0.0.1:${port}`,
    /** `agent: false`: a socket left in a client pool aborts the runner under `--test-force-exit`. */
    request: (target: string, { headers = {}, method = "GET" }: { headers?: Record<string, string>; method?: string } = {}) =>
      new Promise<Answer>((resolve, reject) => {
        http
          .request({ host: "127.0.0.1", port, path: target, method, headers, agent: false }, (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (chunk: Buffer) => chunks.push(chunk));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
          })
          .on("error", reject)
          .end();
      }),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** The app's web build routes over a directory holding `files`, by path from its root. */
export async function servedWebBuild(files: Record<string, string | Buffer>, { compress = false } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "murlan-web-build-"));
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), body);
  }
  const app = express();
  if (compress) app.use(compression());
  process.chdir(root);
  __testables.configureWebBuild(app);
  process.chdir(path.resolve(import.meta.dirname, "..", ".."));
  const site = await served(app);
  return {
    ...site,
    root,
    close: async () => {
      await site.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}
