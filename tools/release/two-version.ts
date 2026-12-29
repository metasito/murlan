// The overlap a release goes through: the live image and the candidate on one Postgres and Valkey,
// a match across both, SIGTERM to the live one, and the match plays on at the candidate.
// `LIVE_IMAGE=… CANDIDATE_IMAGE=… node tools/release/two-version.ts`
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { emitAck, waitFor } from "../../tests/soak/blackBox.ts";
import { cleanUp, connectSeat, deal, play, smokeMatch } from "./match.ts";

const runtime = JSON.parse(readFileSync(path.join(import.meta.dirname, "../../deploy/runtime.json"), "utf8")) as {
  postgresImage: string;
  sigtermGraceMs: number;
};
const env = { ...process.env, POSTGRES_IMAGE: runtime.postgresImage };
const args = ["compose", "-p", `two-version-${process.pid}`, "-f", path.join(import.meta.dirname, "two-version.compose.yml")];
const compose = (...rest: string[]) => execFileSync("docker", [...args, ...rest], { env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const url = (service: string) => `http://${compose("port", service, "5000").trim()}`;
/** The secure session cookie is only sent for a request a proxy marks as https. */
const headers = { "x-forwarded-proto": "https" };

try {
  compose("up", "-d", "--wait", "live");
  compose("up", "-d", "--wait", "candidate");
  const candidate = url("candidate");
  const { host, guest, roomId } = await deal(url("live"), candidate, headers);
  await play([host, guest], 6);

  const hand = () => host.state!.players[host.state!.viewerSeatIndex!]!.hand!.map((c) => c.id);
  const before = hand();
  const gone = waitFor(host.socket, "disconnect", runtime.sigtermGraceMs * 2);
  compose("stop", "-t", String(Math.ceil(runtime.sigtermGraceMs / 1000)), "live");
  assert.ok(await gone, "the live server never dropped its player");

  await connectSeat(host, candidate, headers);
  const state = waitFor(host.socket, "game:state", 15_000);
  const reply = await emitAck(host.socket, "game:rejoin", { roomId }, 15_000);
  assert.ok(await state, `the candidate sent no state on rejoin: ${JSON.stringify(reply)}`);
  assert.deepEqual(hand(), before, "the hand changed across the hand-off");

  await play([host, guest]);
  await cleanUp(candidate, [host, guest], headers);
  // The match above was created and dealt by the live server.
  await smokeMatch(candidate, headers);
  console.log("two versions: the match continued on the candidate, which also dealt its own");
} catch (err) {
  console.error(compose("logs", "--tail", "100", "live", "candidate"));
  throw err;
} finally {
  compose("down", "-v", "--timeout", "1");
}
process.exit(0);
