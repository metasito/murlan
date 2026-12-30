import { Server } from "socket.io";
import type { GameSocket as Socket, SocketServer } from "./socketTypes.ts";
import {
  AUTH_UNAVAILABLE,
  CLIENT_OUTDATED,
  MIN_PROTOCOL_VERSION,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from "../../shared/protocol.ts";
import { NOT_AUTHENTICATED } from "../../shared/handshake.ts";
import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Session, SessionData } from "express-session";
import { userStore } from "../store/userStore.ts";
import { logger } from "../shared/logger.ts";
import { track } from "../shared/inFlight.ts";
import { trackStep } from "../shared/usage.ts";
import { redeemSocketTicket, verifySocketTicket } from "./ticket.ts";
import { isAllowedOrigin } from "../http/cors.ts";
import { admitSocket, socketAuthenticated } from "./connectionCaps.ts";
import { createSocketAdapter } from "./socketAdapter.ts";
import { startInbox } from "../store/instanceInbox.ts";
import { openTableOwners } from "../store/tableOwners.ts";
import { registerRoomHandlers } from "./socketRooms.ts";
import { registerGameplayHandlers } from "./socketGameplay.ts";
import {
  announcePresence,
  answerProbes,
  evictRemoteSessions,
  evictReplacedSession,
  registerDisconnect,
  registerFriendHandlers,
  registerLostPresence,
  registerRestoredPresence,
  registerSessionEviction,
} from "./socketPresence.ts";
import { bindSocketRuntime, cutIfRevokedMeanwhile, registerRevocation } from "./socketRegistry.ts";
import { allowSocketAction, answerUnknownEvents } from "./socketSafety.ts";
import { userRoom, userSocketMap } from "../game/gameRoom.ts";
import { startSweeper, tableWriters, wakeOrphans } from "../game/gamePersistence.ts";
import { resumeOrphanedTables } from "../game/tableLifecycle.ts";
import { createTableRuntime } from "../game/tableRuntime.ts";
import { activeGameStore } from "../store/activeGameStore.ts";
import { roomStore } from "../store/roomStore.ts";
import { friendStore } from "../store/friendStore.ts";
import { registerStopSpectating } from "./seating.ts";
import { storePresence } from "./socketOutbox.ts";
import { deliveryOutbox } from "./delivery.ts";
import { instancePeers } from "./peers.ts";
import { onInstanceGone, openPresence, recordPresence } from "../store/presence.ts";

/**
 * Handshakes one account may complete per minute. Socket.io answers
 * `/socket.io/*` before Express sees it, so no express-rate-limit instance
 * reaches the handshake. Matched to the ticket limiter's 60/min
 * (`server/http/routes/auth.ts`), which mints one ticket per attempt — a smaller budget
 * locks a phone out of its own game while its connection flaps.
 */
const HANDSHAKES_PER_MINUTE = 60;

const HANDSHAKE_WINDOW_MS = 60_000;

/**
 * The wire bounds, named so a test holds them: no per-message deflate,
 * which fails its load run (docs/operations/BACKEND-HARNESS.md § perMessageDeflate); a
 * heartbeat inside one turn (docs/product/DISCONNECT-POLICY.md § 2), where a dead
 * link is found within interval + timeout and a slow one survives any stall
 * shorter than the timeout; and a 16 KiB inbound cap. The largest legitimate
 * intent is a play of 14 card ids (shared/socketSchemas.ts), two orders
 * under the cap; Socket.IO's 100 KB default only sizes what a hostile
 * socket may make each queued intent hold (socketSafety.ts). A native client asks for its ticket
 * after the websocket opens and may wait `REQUEST_TIMEOUT_MS` (lib/requestTimeout.ts) for it, so the
 * connect timeout covers that and the queries behind the handshake.
 */
export const SOCKET_WIRE_OPTIONS = {
  perMessageDeflate: false,
  maxHttpBufferSize: 16_384,
  pingInterval: 10_000,
  pingTimeout: 15_000,
  connectTimeout: 20_000,
} as const;








// ─── Server ───────────────────────────────────────────────────────────────────
/**
 * express-session types its attachment as always present. The handshake reaches
 * the auth guard whether the store answered or not.
 */
type HandshakeRequest = IncomingMessage & {
  session?: Session & Partial<SessionData>;
  sessionID?: string;
};

/**
 * Injects the session into a socket's request. A store that cannot answer is
 * transient, so it is refused the way the auth guard below refuses one — the
 * client retries — and never with the driver's own message.
 */
export function handshakeSession(middleware: RequestHandler) {
  return (socket: { request: IncomingMessage }, next: (err?: Error) => void) => {
    middleware(socket.request as Request, {} as Response, ((err?: unknown) => {
      if (!err) return next();
      logger.error({ err }, "Socket handshake could not load the session");
      next(new Error(AUTH_UNAVAILABLE));
    }) as NextFunction);
  };
}

export function setupSocket(httpServer: HttpServer, sessionMiddleware: RequestHandler) {
  const io: SocketServer = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: {
      // Mirrors the Express allowlist. `origin: "*"` with credentials is both
      // invalid and permissive.
      origin: (origin, callback) => {
        callback(null, isAllowedOrigin(origin));
      },
      methods: ["GET", "POST"],
      credentials: true,
    },
    // `cors` only shapes response headers, and a websocket upgrade carries
    // none of them: without this a disallowed origin still connects.
    allowRequest: (req, callback) => {
      callback(null, isAllowedOrigin(req.headers.origin) && admitSocket(req));
    },
    // Websocket only. A cluster adapter requires sticky sessions, because an
    // HTTP long-polling handshake is spread across several requests that must
    // all reach one instance — and this platform cannot
    // promise that: Cloud Run's session affinity is documented as best effort,
    // and explicitly "you cannot assume that a client will always reconnect to
    // the same instance, even when session affinity is enabled". Leaving
    // polling enabled would trade silently dropped broadcasts for HTTP 400s
    // under exactly the load that creates a second instance.
    transports: ["websocket"],
    ...SOCKET_WIRE_OPTIONS,
  });
  // Before the adapter, which counts its peers by their presence liveness.
  openPresence();
  io.adapter(createSocketAdapter());
  startInbox();
  openTableOwners();
  // Before the first connection: a table action forwarded from another
  // instance arrives in this instance's inbox, not on a socket, and one that
  // lands before the runtime's listener exists is answered by nobody.
  const store = { games: activeGameStore, rooms: roomStore, friends: friendStore };
  const rt = createTableRuntime({
    out: deliveryOutbox(io),
    presence: storePresence(),
    writers: tableWriters(store),
    transport: io,
    peers: instancePeers(),
    store,
  });
  bindSocketRuntime(rt);
  registerRevocation(rt);
  registerLostPresence(rt);
  registerRestoredPresence();
  registerSessionEviction(io);
  registerStopSpectating(rt);

  io.use(handshakeSession(sessionMiddleware));

  /**
   * Handshake auth: a valid session, or a valid unconsumed ticket. Nothing
   * else — accepting a bare `handshake.auth.userId` would let any client
   * connect as any user.
   */
  io.use(async (socket, next) => {
    try {
      // Before the ticket is redeemed: an outdated bundle keeps its ticket and
      // spends none of the handshake budget on a connection it cannot use.
      const version: unknown = socket.handshake.auth?.protocolVersion;
      if (typeof version !== "number" || version < MIN_PROTOCOL_VERSION) {
        return next(new Error(CLIENT_OUTDATED));
      }
      const req = socket.request as HandshakeRequest;
      const sessionUserId = req.session?.userId;
      const ticket = sessionUserId ? null : verifySocketTicket(socket.handshake.auth?.ticket);
      const claimedUserId = sessionUserId ?? ticket?.userId;

      if (!claimedUserId) return next(new Error(NOT_AUTHENTICATED));
      socket.data.sid = sessionUserId ? req.sessionID : ticket?.sid;

      // The session or the ticket has already proved this id, so the budget is
      // keyed on it and spent *before* the account's first query rather than
      // after it — the queries are what the limit exists to bound.
      socket.data.userId = claimedUserId;
      if (
        !allowSocketAction(
          socket,
          "connection",
          HANDSHAKES_PER_MINUTE,
          HANDSHAKE_WINDOW_MS
        )
      ) {
        logger.warn({ userId: claimedUserId }, "Handshake refused — too many connections");
        return next(new Error("Too many connections"));
      }

      const [redeemed, user] = await Promise.all([
        ticket ? redeemSocketTicket(ticket) : true,
        userStore.getUser(claimedUserId),
      ]);
      if (!redeemed || !user || user.suspendedAt) return next(new Error(NOT_AUTHENTICATED));
      return next();
    } catch (err) {
      logger.error({ err }, "Socket handshake failed");
      return next(new Error(AUTH_UNAVAILABLE));
    }
  });

  io.on("connection", async (socket: Socket) => {
    socketAuthenticated(socket.request);
    const userId = socket.data.userId as string;
    // The mapping has to name the new socket before the old one is closed —
    // see evictReplacedSession for what reads it on the way out.
    const replacedSocketId = userSocketMap.get(userId);
    userSocketMap.set(userId, socket.id);
    // Before the first `await`, like every listener below: a send addressed to
    // this account between here and the end of the handler must find it.
    void socket.join(userRoom(userId));
    trackStep("app.opened", userId);
    if (replacedSocketId && replacedSocketId !== socket.id) {
      evictReplacedSession(io, rt, userId, replacedSocketId, socket);
    }
    evictRemoteSessions(io, userId, socket);
    logger.debug({ userId, socketId: socket.id }, "Socket connected");

    // Every registration below must run before this function's first `await`.
    // Socket.io delivers packets the instant the transport is up, and a client
    // that emits from its own "connect" handler — OnlineGameContext fires
    // game:rejoin there — beats an `await` placed ahead of them. A packet with
    // no listener is dropped silently. The work that needs the database runs
    // after instead.
    const ctx = { rt, socket, userId };
    answerUnknownEvents(socket);
    answerProbes(socket);
    registerRoomHandlers(ctx);
    registerGameplayHandlers(ctx);
    registerFriendHandlers(ctx);
    registerDisconnect(ctx);
    recordPresence(userId, socket.id);

    // Beside the announcement, not ahead of it: that one clears the disconnect grace, which has to
    // happen before this socket can drop again.
    await track(Promise.all([announcePresence(ctx), cutIfRevokedMeanwhile(socket, userId)]));
  });

  startSweeper(rt, resumeOrphanedTables);
  // The timers of every table a dead instance owned died with it.
  onInstanceGone(wakeOrphans);

  return { io, rt };
}




