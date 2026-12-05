import {
  addPlayer,
  applySpin,
  createGame,
  currentPlayer,
  GameError,
  removePlayer,
  resetGame,
  rollFace,
  setConnected,
  startGame,
  type Face,
  type GameState,
} from "./game";

export interface ControllerOptions {
  startingGelt?: number;
  /** Source of randomness for spins; injectable for tests. */
  random?: () => number;
  /** How long a bot (or a disconnected player) waits before spinning. */
  autoSpinDelayMs?: number;
}

export type Listener = (state: GameState) => void;

/**
 * Owns one table's state and the one piece of behaviour that is not a pure
 * rule: seats that cannot act for themselves (bots, dropped connections) get
 * spun for after a short delay, so a game never stalls.
 */
export class GameController {
  state: GameState;
  private readonly random: () => number;
  private readonly autoSpinDelayMs: number;
  private readonly listeners = new Set<Listener>();
  private autoSpinTimer: ReturnType<typeof setTimeout> | null = null;
  private botCount = 0;

  constructor(options: ControllerOptions = {}) {
    this.state = createGame(options.startingGelt);
    this.random = options.random ?? Math.random;
    this.autoSpinDelayMs = options.autoSpinDelayMs ?? 1400;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  addPlayer(id: string, name: string): void {
    this.commit(addPlayer(this.state, { id, name }));
  }

  addBot(): string {
    this.botCount += 1;
    const id = `bot-${this.botCount}`;
    const name = BOT_NAMES[(this.botCount - 1) % BOT_NAMES.length];
    this.commit(addPlayer(this.state, { id, name, isBot: true }));
    return id;
  }

  removePlayer(id: string): void {
    this.commit(removePlayer(this.state, id));
  }

  setConnected(id: string, connected: boolean): void {
    this.commit(setConnected(this.state, id, connected));
  }

  start(byPlayerId: string): void {
    this.requireHost(byPlayerId);
    this.commit(startGame(this.state));
  }

  /** Spin for a player. Returns the face so callers can echo it. */
  spin(playerId: string): Face {
    const face = rollFace(this.random);
    this.commit(applySpin(this.state, playerId, face));
    return face;
  }

  playAgain(byPlayerId: string): void {
    this.requireHost(byPlayerId);
    if (this.state.phase === "playing")
      throw new GameError("The game is still running.");
    this.commit(resetGame(this.state));
  }

  dispose(): void {
    this.clearAutoSpin();
    this.listeners.clear();
  }

  private requireHost(playerId: string): void {
    if (this.state.hostId !== playerId)
      throw new GameError("Only the host can do that.");
  }

  private commit(next: GameState): void {
    this.state = next;
    for (const listener of this.listeners) listener(next);
    this.scheduleAutoSpin();
  }

  private scheduleAutoSpin(): void {
    this.clearAutoSpin();
    const player = currentPlayer(this.state);
    if (!player || (!player.isBot && player.connected)) return;
    this.autoSpinTimer = setTimeout(() => {
      this.autoSpinTimer = null;
      const stillUp = currentPlayer(this.state);
      if (!stillUp || stillUp.id !== player.id) return;
      try {
        this.spin(player.id);
      } catch {
        // The state moved under us; the next commit reschedules.
      }
    }, this.autoSpinDelayMs);
  }

  private clearAutoSpin(): void {
    if (this.autoSpinTimer !== null) {
      clearTimeout(this.autoSpinTimer);
      this.autoSpinTimer = null;
    }
  }
}

export const BOT_NAMES = [
  "Judah",
  "Hannah",
  "Mattathias",
  "Yocheved",
  "Eleazar",
  "Miriam",
  "Jonathan",
];
