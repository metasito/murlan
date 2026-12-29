import path from "node:path";
import { GAME_SCHEMA_VERSION } from "../../shared/persistedEnvelope.ts";
import { INSTANCE_PROTOCOL_VERSION } from "../../server/game/instanceMessages.ts";
import { OFFLINE_SAVE_VERSION } from "../../lib/offlineSave.ts";
import { PROTOCOL_VERSION } from "../../shared/protocol.ts";
import { programFor, shapeHash, typeShape } from "./typeShape.ts";

const root = path.resolve(import.meta.dirname, "..", "..");

export const STORED_SHAPES = "tests/fixtures/storedShapes.json";

const PROBE = "tests/server/storedShapeProbe.ts";
const PROBE_TEXT = [
  `import type { toEnvelope } from "../../server/game/tableState.ts";`,
  `import type { OfflineSave } from "../../lib/offlineSave.ts";`,
  `import type { ClientToServerEvents, ServerToClientEvents } from "../../shared/protocol.ts";`,
  `type Sent<A> = { [I in keyof A]: A[I] extends (...reply: infer R) => void ? R : A[I] };`,
  `type Payloads<M> = { [E in keyof M]: M[E] extends (...args: infer A) => void ? Sent<A> : never };`,
  `import type { InstanceBroadcasts, PeerMessage } from "../../server/game/instanceMessages.ts";`,
  `export type instance = { inbox: PeerMessage; broadcast: InstanceBroadcasts };`,
  `export type activeGames = ReturnType<typeof toEnvelope>;`,
  `export type offlineSave = OfflineSave;`,
  `export type wire = { toClient: Payloads<ServerToClientEvents>; toServer: Payloads<ClientToServerEvents> };`,
].join("\n");

export const DOCUMENTS = {
  activeGames: {
    version: GAME_SCHEMA_VERSION,
    bump: "GAME_SCHEMA_VERSION, by adding its step to ENVELOPE_UPGRADES in shared/persistedEnvelope.ts",
    golden: " Keep the old version's fixture and add tests/fixtures/activeGames.v<new>.json.",
  },
  offlineSave: {
    version: OFFLINE_SAVE_VERSION,
    bump: "OFFLINE_SAVE_VERSION in lib/offlineSave.ts",
    golden: " Regenerate tests/fixtures/offlineSave.json through encodeOfflineSave.",
  },
  wire: {
    version: PROTOCOL_VERSION,
    bump: "PROTOCOL_VERSION in shared/protocol.ts",
    golden: " Raise MIN_PROTOCOL_VERSION if bundles in the field cannot read the change.",
  },
  instance: {
    version: INSTANCE_PROTOCOL_VERSION,
    bump: "INSTANCE_PROTOCOL_VERSION in server/game/instanceMessages.ts",
    golden: " The previous release runs beside this one and must still cope: add, never rename or remeaning.",
  },
} as const;
export type Document = keyof typeof DOCUMENTS;

export function shapes(override: Record<string, string> = {}): Record<Document, string> {
  const program = programFor([PROBE], { [PROBE]: PROBE_TEXT, ...override });
  const checker = program.getTypeChecker();
  const probe = program.getSourceFile(path.join(root, PROBE))!;
  const exports = checker.getExportsOfModule(checker.getSymbolAtLocation(probe)!);
  const shapeOf = (name: Document) =>
    typeShape(checker, checker.getDeclaredTypeOfSymbol(exports.find((s) => s.name === name)!));
  return Object.fromEntries(Object.keys(DOCUMENTS).map((name) => [name, shapeOf(name as Document)])) as Record<Document, string>;
}

export const shapeHashes = (override?: Record<string, string>) =>
  Object.fromEntries(Object.entries(shapes(override)).map(([name, shape]) => [name, shapeHash(shape)])) as Record<Document, string>;
