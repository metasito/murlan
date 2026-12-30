/**
 * perMessageDeflate, measured before it is argued about. NO production
 * config changes here: server/socket/socket.ts sets no perMessageDeflate,
 * and this script cannot turn it on.
 *
 * What it measures: representative game:state-sized JSON payloads (1.5–2.5
 * KB, the full sanitized state a seat receives) through raw deflate — what
 * permessage-deflate puts on the wire — with and without context takeover,
 * at zlib levels 1/3/6: wire bytes saved and CPU per message.
 *
 * What it cannot measure: ack p99 and event-loop lag under load. Those need
 * the load harness (§ Load in docs/operations/BACKEND-HARNESS.md) against a staging
 * build with the flag flipped there. So the verdict vocabulary is
 * "candidate" / "no", never "adopt".
 *
 * Decision rule, written before measuring (docs/operations/BACKEND-HARNESS.md
 * § perMessageDeflate): candidate only if wire saving ≥ 35% at 2 KB AND
 * added CPU ≤ 0.05 ms/message; adoption additionally requires a load run
 * showing ack p99 regression < 10%. "No" with numbers is a success.
 *
 * Usage: node scripts/bench/bench-deflate.mjs [--iterations 2000]
 */
import { createDeflateRaw, deflateRawSync, constants } from "node:zlib";
import { isInvokedDirectly } from "../lib/entry.mjs";

export const DEFLATE_RULE = { minWireSavingPct: 35, maxCpuMsPerMessage: 0.05, atBytes: 2048 };

/** A deterministic game:state-shaped payload of about `targetBytes`: hands, counts, turn, seq. */
export function representativePayload(targetBytes, seed = 1) {
  let state = seed >>> 0 || 1;
  const rand = () => {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5; state >>>= 0;
    return state / 0x100000000;
  };
  const ranks = ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2"];
  const suits = ["spades", "hearts", "diamonds", "clubs"];
  const card = () => {
    const rank = ranks[Math.floor(rand() * ranks.length)];
    const suit = suits[Math.floor(rand() * suits.length)];
    return { id: `${rank}-${suit}-${Math.floor(rand() * 2)}`, rank, suit, value: Math.floor(rand() * 52) };
  };
  const players = Array.from({ length: 4 }, (_, seat) => ({
    seatIndex: seat,
    userId: `user-${seat}-${Math.floor(rand() * 1e9).toString(36)}`,
    username: `player_${seat}`,
    handCount: 13,
    hand: seat === 0 ? Array.from({ length: 13 }, card) : [],
    vacated: false,
  }));
  const payload = {
    roomId: "00000000-0000-4000-8000-000000000001",
    viewerSeatIndex: 0,
    currentTurnIndex: Math.floor(rand() * 4),
    roundOver: false,
    players,
    lastMove: { seq: Math.floor(rand() * 60), seatIndex: 1, cards: [card(), card()] },
    turn: `turn-${Math.floor(rand() * 1e12).toString(36)}`,
    turnRemainingMs: 24000,
    scores: [120, 85, 200, 40],
    // History a real state carries; sized to land near the target.
    moveLog: [],
  };
  while (Buffer.byteLength(JSON.stringify(payload)) < targetBytes) {
    payload.moveLog.push({ seat: Math.floor(rand() * 4), cards: [card()], handCounts: [12, 11, 13, 9] });
  }
  return Buffer.from(JSON.stringify(payload));
}

export function decideDeflate({ wireSavingPct, cpuMsPerMessage }) {
  const reasons = [];
  if (!Number.isFinite(wireSavingPct) || !Number.isFinite(cpuMsPerMessage)) {
    reasons.push(`no measurement (saving ${wireSavingPct}%, CPU ${cpuMsPerMessage}ms/msg)`);
  }
  if (wireSavingPct < DEFLATE_RULE.minWireSavingPct) {
    reasons.push(`wire saving ${wireSavingPct.toFixed(1)}% < ${DEFLATE_RULE.minWireSavingPct}%`);
  }
  if (cpuMsPerMessage > DEFLATE_RULE.maxCpuMsPerMessage) {
    reasons.push(`CPU ${cpuMsPerMessage.toFixed(3)}ms/msg > ${DEFLATE_RULE.maxCpuMsPerMessage}ms/msg`);
  }
  return reasons.length
    ? { verdict: "no", reasons }
    : { verdict: "candidate", reasons: ["bench gates pass; adoption still needs a load run (ack p99 regression < 10%)"] };
}

function measureNoContext(payloads, level) {
  for (const payload of payloads.slice(0, 50)) deflateRawSync(payload, { level });
  const started = performance.now();
  let wire = 0;
  for (const payload of payloads) wire += deflateRawSync(payload, { level }).length;
  const cpuMs = (performance.now() - started) / payloads.length;
  return { wireBytesPerMessage: wire / payloads.length, cpuMsPerMessage: cpuMs };
}

/**
 * Context takeover: one deflate stream, sync-flush per message, as ws does when it keeps the window.
 * The per-message await is inside the timing, so this CPU column is an upper
 * bound the no-context column (a sync loop) is not charged for — read a
 * context "no" on CPU as inconclusive, which the calibration line is for.
 */
async function measureContext(payloads, level) {
  const stream = createDeflateRaw({ level });
  let wire = 0;
  stream.on("data", (chunk) => { wire += chunk.length; });
  const started = performance.now();
  for (const payload of payloads) {
    await new Promise((resolve, reject) => {
      stream.write(payload, (err) => (err ? reject(err) : stream.flush(constants.Z_SYNC_FLUSH, resolve)));
    });
  }
  const cpuMs = (performance.now() - started) / payloads.length;
  // Drain before reading the wire total: the last flush's bytes can still be
  // in flight to the data listener when its callback resolves.
  await new Promise((resolve, reject) => {
    stream.on("end", resolve);
    stream.on("error", reject);
    stream.end();
  });
  return { wireBytesPerMessage: wire / payloads.length, cpuMsPerMessage: cpuMs };
}

async function main() {
  const at = process.argv.indexOf("--iterations");
  const iterations = at === -1 ? 2000 : Number(process.argv[at + 1]);
  if (!Number.isInteger(iterations) || iterations < 10 || iterations > 100_000) {
    console.error("--iterations must be an integer in 10..100000");
    process.exit(2);
  }
  console.log(`bench-deflate: ${iterations} payloads per cell; rule: saving ≥${DEFLATE_RULE.minWireSavingPct}% and CPU ≤${DEFLATE_RULE.maxCpuMsPerMessage}ms/msg at ~2KB`);
  // Calibration: CPU here is this machine's, and a shared/throttled box
  // inflates it past the gate on its own. Judge the CPU column against this
  // baseline, and re-run on a staging-sized machine before believing a "no".
  const calibration = Array.from({ length: iterations }, (_, i) => representativePayload(2048, i + 1));
  const calStarted = performance.now();
  for (const payload of calibration) JSON.stringify(JSON.parse(payload));
  console.log(`bench-deflate: calibration JSON round-trip ${((performance.now() - calStarted) / iterations).toFixed(3)}ms/msg on this machine`);
  for (const target of [1536, 2048, 2560]) {
    const payloads = Array.from({ length: iterations }, (_, i) => representativePayload(target, i + 1));
    const plain = payloads.reduce((sum, p) => sum + p.length, 0) / payloads.length;
    for (const level of [1, 3, 6]) {
      for (const [mode, measure] of [["no-context", measureNoContext], ["context", measureContext]]) {
        const { wireBytesPerMessage, cpuMsPerMessage } = await measure(payloads, level);
        const saving = (1 - wireBytesPerMessage / plain) * 100;
        const decision = target === DEFLATE_RULE.atBytes
          ? ` → ${decideDeflate({ wireSavingPct: saving, cpuMsPerMessage }).verdict}`
          : "";
        console.log(
          `  ${plain.toFixed(0)}B level ${level} ${mode.padEnd(10)} wire ${wireBytesPerMessage.toFixed(0)}B ` +
            `(-${saving.toFixed(1)}%) cpu ${cpuMsPerMessage.toFixed(3)}ms/msg${decision}`
        );
      }
    }
  }
  console.log("bench-deflate: measure-only — production config unchanged; a candidate still needs the load run");
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  main().catch((err) => {
    console.error("bench-deflate: crashed", err);
    process.exit(1);
  });
}
