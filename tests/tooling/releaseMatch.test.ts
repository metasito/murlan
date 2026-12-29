import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { smokeMatch } from "../../tools/release/match.ts";

test("a smoke match that fails still deletes its account, registered at a deliverable address", async () => {
  const seen: string[] = [];
  let email = "";
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    seen.push(`${req.method} ${req.url}`);
    if (req.url === "/api/auth/register") {
      email = (JSON.parse(body) as { email: string }).email;
      res.writeHead(202, { "set-cookie": "sid=1" }).end();
    } else res.writeHead(req.method === "DELETE" ? 200 : 500).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await assert.rejects(smokeMatch(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
    assert.match(email, /^delivered\+\w+@resend\.dev$/);
    assert.equal(seen.at(-1), "DELETE /api/users/me");
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
