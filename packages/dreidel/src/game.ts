/*
 * The rules of dreidel, as pure functions over an immutable game state.
 * Nothing in here knows about sockets, timers or the DOM, so the same code
 * runs on the server (authoritative) and in the browser (local play).
 */

export const FACES = ["nun", "gimel", "hey", "shin"] as const;
export type Face = (typeof FACES)[number];

export interface FaceInfo {
  letter: string;
  name: string;
  /** The word the letter stands for in the traditional acronym. */
  word: string;
  rule: string;
}

export const FACE_INFO: Record<Face, FaceInfo> = {
  nun: {
    letter: "נ",
    name: "Nun",
    word: "nisht (nothing)",
    rule: "Nothing happens.",
  },
  gimel: {
    letter: "ג",
    name: "Gimel",
    word: "gantz (all)",
    rule: "Take the whole pot.",
  },
  hey: {
    letter: "ה",
    name: "Hey",
    word: "halb (half)",
    rule: "Take half the pot, rounded up.",
  },
  shin: {
    letter: "ש",
    name: "Shin",
    word: "shtel arayn (put in)",
    rule: "Put one piece in the pot.",
  },
};

export const DEFAULT_STARTING_GELT = 10;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

export type Phase = "lobby" | "playing" | "finished";

export interface Player {
  id: string;
  name: string;
  gelt: number;
  isBot: boolean;
  connected: boolean;
  /** Out of the game: no gelt left when a payment came due. */
  out: boolean;
}

export type LogEntry =
  | { kind: "start"; seq: number; startingGelt: number }
  | { kind: "ante"; seq: number; round: number; potAfter: number }
  | {
      kind: "spin";
      seq: number;
      playerId: string;
      face: Face;
      delta: number;
      potAfter: number;
    }
  | { kind: "out"; seq: number; playerId: string }
  | { kind: "win"; seq: number; playerId: string; gelt: number };

export interface GameState {
  phase: Phase;
  hostId: string | null;
  players: Player[];
  pot: number;
  /** Index into players of whoever spins next. */
  turnIndex: number;
  round: number;
  startingGelt: number;
  /** Monotonic counter so clients can tell a new spin from a repeat. */
  seq: number;
  lastSpin: { playerId: string; face: Face; delta: number; seq: number } | null;
  winnerId: string | null;
  log: LogEntry[];
}

export const MAX_LOG = 60;

export class GameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GameError";
  }
}

export function createGame(startingGelt = DEFAULT_STARTING_GELT): GameState {
  return {
    phase: "lobby",
    hostId: null,
    players: [],
    pot: 0,
    turnIndex: 0,
    round: 0,
    startingGelt,
    seq: 0,
    lastSpin: null,
    winnerId: null,
    log: [],
  };
}

export function activePlayers(state: GameState): Player[] {
  return state.players.filter((p) => !p.out);
}

export function currentPlayer(state: GameState): Player | null {
  if (state.phase !== "playing") return null;
  return state.players[state.turnIndex] ?? null;
}

export function findPlayer(state: GameState, id: string): Player | undefined {
  return state.players.find((p) => p.id === id);
}

/** Omit distributed over the union, so each kind keeps its own fields. */
type Unsequenced<T> = T extends unknown ? Omit<T, "seq"> : never;

function pushLog(state: GameState, entry: Unsequenced<LogEntry>): GameState {
  const seq = state.seq + 1;
  const log = [...state.log, { ...entry, seq } as LogEntry].slice(-MAX_LOG);
  return { ...state, seq, log };
}

export function addPlayer(
  state: GameState,
  player: Pick<Player, "id" | "name"> &
    Partial<Pick<Player, "isBot" | "connected">>,
): GameState {
  if (state.phase !== "lobby")
    throw new GameError("The game has already started.");
  if (state.players.length >= MAX_PLAYERS)
    throw new GameError("The table is full.");
  if (findPlayer(state, player.id))
    throw new GameError("That player is already seated.");
  const seated: Player = {
    id: player.id,
    name: player.name,
    gelt: 0,
    isBot: player.isBot ?? false,
    connected: player.connected ?? true,
    out: false,
  };
  return {
    ...state,
    players: [...state.players, seated],
    hostId: state.hostId ?? (seated.isBot ? null : seated.id),
  };
}

export function removePlayer(state: GameState, id: string): GameState {
  const idx = state.players.findIndex((p) => p.id === id);
  if (idx === -1) return state;
  const players = state.players.filter((p) => p.id !== id);
  let hostId = state.hostId;
  if (hostId === id) {
    hostId = players.find((p) => !p.isBot)?.id ?? null;
  }
  if (state.phase === "lobby") {
    return { ...state, players, hostId };
  }
  // Mid-game, leaving forfeits: the seat is folded rather than deleted so
  // the log and turn order keep making sense.
  const folded = state.players.map((p) =>
    p.id === id ? { ...p, out: true, connected: false } : p,
  );
  let next: GameState = { ...state, players: folded, hostId };
  next = pushLog(next, { kind: "out", playerId: id });
  if (state.phase === "playing") {
    next = settle(next, state.turnIndex === idx);
  }
  return next;
}

export function setConnected(
  state: GameState,
  id: string,
  connected: boolean,
): GameState {
  if (!findPlayer(state, id)) return state;
  return {
    ...state,
    players: state.players.map((p) => (p.id === id ? { ...p, connected } : p)),
  };
}

export function startGame(state: GameState): GameState {
  if (state.phase === "playing")
    throw new GameError("The game is already running.");
  if (state.players.length < MIN_PLAYERS) {
    throw new GameError(`You need at least ${MIN_PLAYERS} players.`);
  }
  let next: GameState = {
    ...state,
    phase: "playing",
    pot: 0,
    turnIndex: 0,
    round: 0,
    lastSpin: null,
    winnerId: null,
    log: [],
    players: state.players.map((p) => ({
      ...p,
      gelt: state.startingGelt,
      out: false,
    })),
  };
  next = pushLog(next, { kind: "start", startingGelt: state.startingGelt });
  return ante(next);
}

/** Everyone still in puts one piece in. Happens at the start and whenever the pot runs dry. */
function ante(state: GameState): GameState {
  const players = state.players.map((p) => {
    if (p.out) return p;
    if (p.gelt < 1) return { ...p, out: true };
    return { ...p, gelt: p.gelt - 1 };
  });
  const paid = players.filter((p, i) => !p.out && !state.players[i].out).length;
  let next: GameState = {
    ...state,
    players,
    pot: state.pot + paid,
    round: state.round + 1,
  };
  for (let i = 0; i < players.length; i++) {
    if (players[i].out && !state.players[i].out) {
      next = pushLog(next, { kind: "out", playerId: players[i].id });
    }
  }
  return pushLog(next, { kind: "ante", round: next.round, potAfter: next.pot });
}

export function rollFace(random: () => number = Math.random): Face {
  const r = Math.min(Math.floor(random() * FACES.length), FACES.length - 1);
  return FACES[r];
}

export function applySpin(
  state: GameState,
  playerId: string,
  face: Face,
): GameState {
  if (state.phase !== "playing")
    throw new GameError("The game is not running.");
  const current = currentPlayer(state);
  if (!current || current.id !== playerId)
    throw new GameError("It is not your turn.");

  let pot = state.pot;
  let gelt = current.gelt;
  let delta = 0;
  let out = false;
  switch (face) {
    case "nun":
      break;
    case "gimel":
      delta = pot;
      break;
    case "hey":
      delta = Math.ceil(pot / 2);
      break;
    case "shin":
      if (gelt < 1) {
        out = true;
      } else {
        delta = -1;
      }
      break;
  }
  pot -= delta;
  gelt += delta;
  if (gelt === 0) out = true;

  let next: GameState = {
    ...state,
    pot,
    players: state.players.map((p) =>
      p.id === playerId ? { ...p, gelt, out } : p,
    ),
  };
  next = pushLog(next, { kind: "spin", playerId, face, delta, potAfter: pot });
  next = { ...next, lastSpin: { playerId, face, delta, seq: next.seq } };
  if (out && !current.out) {
    next = pushLog(next, { kind: "out", playerId });
  }
  return settle(next, true);
}

/**
 * After anything that changes who is in or how much is in the pot: declare a
 * winner, refill an empty pot, and hand the turn to the next live player.
 */
function settle(state: GameState, advanceTurn: boolean): GameState {
  let next = state;
  let alive = activePlayers(next);
  if (alive.length <= 1) {
    return finish(next, alive[0] ?? null);
  }
  if (next.pot <= 1) {
    next = ante(next);
    alive = activePlayers(next);
    if (alive.length <= 1) {
      return finish(next, alive[0] ?? null);
    }
  }
  const n = next.players.length;
  let idx = next.turnIndex;
  if (advanceTurn || next.players[idx].out) {
    for (let step = 1; step <= n; step++) {
      const candidate = (next.turnIndex + step) % n;
      if (!next.players[candidate].out) {
        idx = candidate;
        break;
      }
    }
  }
  return { ...next, turnIndex: idx };
}

function finish(state: GameState, winner: Player | null): GameState {
  let next: GameState = {
    ...state,
    phase: "finished",
    winnerId: winner?.id ?? null,
    pot: 0,
    players: state.players.map((p) =>
      winner && p.id === winner.id ? { ...p, gelt: p.gelt + state.pot } : p,
    ),
  };
  if (winner) {
    const w = findPlayer(next, winner.id)!;
    next = pushLog(next, { kind: "win", playerId: w.id, gelt: w.gelt });
  }
  return next;
}

/** Back to the lobby with the same seats, ready for another round. */
export function resetGame(state: GameState): GameState {
  return {
    ...createGame(state.startingGelt),
    hostId: state.hostId,
    players: state.players.map((p) => ({ ...p, gelt: 0, out: false })),
  };
}
