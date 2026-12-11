import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { randomInt } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";
import {
  decodeClientMessage,
  encode,
  GameController,
  GameError,
  ROOM_CODE_LENGTH,
  type ClientMessage,
  type ServerMessage,
} from "@sc/dreidel";

/*
 * One process, many tables. A table (room) is a GameController plus the
 * sockets seated at it. The controller is the single source of truth: every
 * change it commits is broadcast to the room as a full state snapshot, which
 * keeps clients trivially correct at the cost of a few hundred bytes a spin.
 */

const PORT = Number(process.env.PORT ?? 8000);
const HOST = process.env.HOST ?? "0.0.0.0";
const MAX_ROOMS = Number(process.env.MAX_ROOMS ?? 500);
const HEARTBEAT_MS = 30_000;
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

interface Seat {
  code: string;
  playerId: string;
}

interface Room {
  code: string;
  controller: GameController;
  sockets: Map<string, WebSocket>;
  unsubscribe: () => void;
}

const rooms = new Map<string, Room>();
const seats = new WeakMap<WebSocket, Seat>();
const alive = new WeakSet<WebSocket>();

let playerCounter = 0;

function send(ws: WebSocket, message: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(encode(message));
}

function fail(ws: WebSocket, message: string): void {
  send(ws, { type: "error", message });
}

function newRoomCode(): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I or O: they read as digits
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = "";
    for (let i = 0; i < ROOM_CODE_LENGTH; i++)
      code += letters[randomInt(letters.length)];
    if (!rooms.has(code)) return code;
  }
  throw new Error("Could not find a free room code.");
}

function createRoom(): Room {
  if (rooms.size >= MAX_ROOMS)
    throw new GameError("The server is full right now. Try again later.");
  const code = newRoomCode();
  const controller = new GameController();
  const room: Room = {
    code,
    controller,
    sockets: new Map(),
    unsubscribe: () => {},
  };
  room.unsubscribe = controller.subscribe((state) => {
    for (const ws of room.sockets.values())
      send(ws, { type: "state", code, state });
  });
  rooms.set(code, room);
  return room;
}

function closeRoomIfEmpty(room: Room): void {
  if (room.sockets.size > 0) return;
  room.unsubscribe();
  room.controller.dispose();
  rooms.delete(room.code);
}

function seat(ws: WebSocket, room: Room, name: string): void {
  playerCounter += 1;
  const playerId = `p${playerCounter}`;
  room.controller.addPlayer(playerId, name);
  room.sockets.set(playerId, ws);
  seats.set(ws, { code: room.code, playerId });
  send(ws, { type: "joined", code: room.code, playerId });
  send(ws, { type: "state", code: room.code, state: room.controller.state });
}

function leave(ws: WebSocket, reason: "left" | "closed"): void {
  const current = seats.get(ws);
  if (!current) return;
  seats.delete(ws);
  const room = rooms.get(current.code);
  if (!room) return;
  room.sockets.delete(current.playerId);
  if (reason === "left" || room.controller.state.phase === "lobby") {
    room.controller.removePlayer(current.playerId);
  } else {
    // A dropped connection mid-game keeps its seat; the controller spins
    // for it so the table is not held hostage by someone's wifi.
    room.controller.setConnected(current.playerId, false);
  }
  closeRoomIfEmpty(room);
}

function handle(ws: WebSocket, message: ClientMessage): void {
  const current = seats.get(ws);
  switch (message.type) {
    case "ping":
      send(ws, { type: "pong" });
      return;
    case "create": {
      if (current)
        throw new GameError("You are already at a table. Leave it first.");
      const room = createRoom();
      seat(ws, room, message.name);
      return;
    }
    case "join": {
      if (current)
        throw new GameError("You are already at a table. Leave it first.");
      const room = rooms.get(message.code);
      if (!room) throw new GameError(`No table with code ${message.code}.`);
      seat(ws, room, message.name);
      return;
    }
    case "leave":
      leave(ws, "left");
      send(ws, { type: "left" });
      return;
  }
  if (!current) throw new GameError("Join a table first.");
  const room = rooms.get(current.code);
  if (!room) throw new GameError("That table is gone.");
  switch (message.type) {
    case "addBot":
      if (room.controller.state.hostId !== current.playerId) {
        throw new GameError("Only the host can add bots.");
      }
      room.controller.addBot();
      return;
    case "start":
      room.controller.start(current.playerId);
      return;
    case "spin":
      room.controller.spin(current.playerId);
      return;
    case "playAgain":
      room.controller.playAgain(current.playerId);
      return;
  }
}

function onHttp(req: IncomingMessage, res: ServerResponse): void {
  if (req.url === "/health" || req.url === "/") {
    const players = [...rooms.values()].reduce((n, r) => n + r.sockets.size, 0);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, players }));
    return;
  }
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("not found");
}

const httpServer = createServer(onHttp);
const wss = new WebSocketServer({
  server: httpServer,
  maxPayload: 4 * 1024,
  verifyClient: ({ origin }: { origin: string | undefined }) =>
    allowedOrigins.length === 0 ||
    (origin !== undefined && allowedOrigins.includes(origin)),
});

wss.on("connection", (ws) => {
  alive.add(ws);
  ws.on("pong", () => alive.add(ws));
  ws.on("message", (data, isBinary) => {
    if (isBinary) return;
    const message = decodeClientMessage(data.toString());
    if (!message) {
      fail(ws, "That message did not make sense.");
      return;
    }
    try {
      handle(ws, message);
    } catch (err) {
      if (err instanceof GameError) {
        fail(ws, err.message);
      } else {
        console.error(err);
        fail(ws, "Something went wrong on the server.");
      }
    }
  });
  ws.on("close", () => leave(ws, "closed"));
  ws.on("error", (err) => console.error("socket error", err));
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.has(ws)) {
      ws.terminate();
      continue;
    }
    alive.delete(ws);
    ws.ping();
  }
}, HEARTBEAT_MS);

function shutdown(): void {
  clearInterval(heartbeat);
  for (const ws of wss.clients) ws.close(1001, "server shutting down");
  wss.close();
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

httpServer.listen(PORT, HOST, () => {
  console.log(`dreidel server listening on http://${HOST}:${PORT}`);
});
