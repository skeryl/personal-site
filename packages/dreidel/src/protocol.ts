import { z } from "zod";
import { FACES, MAX_LOG } from "./game";

/*
 * Everything that crosses the socket, as zod schemas. The server validates
 * what clients send; clients validate what the server sends. Both sides
 * import the inferred types, so a protocol change is a type error on
 * whichever side forgot about it.
 */

export const PlayerNameSchema = z
  .string()
  .trim()
  .min(1, "Pick a name.")
  .max(24, "Keep names under 24 characters.");

export const ROOM_CODE_LENGTH = 4;
export const RoomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    new RegExp(`^[A-Z]{${ROOM_CODE_LENGTH}}$`),
    "Room codes are four letters.",
  );

export const FaceSchema = z.enum(FACES);

export const PlayerSchema = z.object({
  id: z.string(),
  name: z.string(),
  gelt: z.number().int(),
  isBot: z.boolean(),
  connected: z.boolean(),
  out: z.boolean(),
});

const seq = z.number().int();

export const LogEntrySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("start"), seq, startingGelt: z.number().int() }),
  z.object({
    kind: z.literal("ante"),
    seq,
    round: z.number().int(),
    potAfter: z.number().int(),
  }),
  z.object({
    kind: z.literal("spin"),
    seq,
    playerId: z.string(),
    face: FaceSchema,
    delta: z.number().int(),
    potAfter: z.number().int(),
  }),
  z.object({ kind: z.literal("out"), seq, playerId: z.string() }),
  z.object({
    kind: z.literal("win"),
    seq,
    playerId: z.string(),
    gelt: z.number().int(),
  }),
]);

export const GameStateSchema = z.object({
  phase: z.enum(["lobby", "playing", "finished"]),
  hostId: z.string().nullable(),
  players: z.array(PlayerSchema),
  pot: z.number().int(),
  turnIndex: z.number().int(),
  round: z.number().int(),
  startingGelt: z.number().int(),
  seq,
  lastSpin: z
    .object({
      playerId: z.string(),
      face: FaceSchema,
      delta: z.number().int(),
      seq,
    })
    .nullable(),
  winnerId: z.string().nullable(),
  log: z.array(LogEntrySchema).max(MAX_LOG),
});

export const ClientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("create"), name: PlayerNameSchema }),
  z.object({
    type: z.literal("join"),
    code: RoomCodeSchema,
    name: PlayerNameSchema,
  }),
  z.object({ type: z.literal("addBot") }),
  z.object({ type: z.literal("start") }),
  z.object({ type: z.literal("spin") }),
  z.object({ type: z.literal("playAgain") }),
  z.object({ type: z.literal("leave") }),
  z.object({ type: z.literal("ping") }),
]);

export const ServerMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("joined"),
    code: RoomCodeSchema,
    playerId: z.string(),
  }),
  z.object({
    type: z.literal("state"),
    code: RoomCodeSchema,
    state: GameStateSchema,
  }),
  z.object({ type: z.literal("left") }),
  z.object({ type: z.literal("error"), message: z.string() }),
  z.object({ type: z.literal("pong") }),
]);

export type ClientMessage = z.infer<typeof ClientMessageSchema>;
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

export function encode(message: ClientMessage | ServerMessage): string {
  return JSON.stringify(message);
}

/** Parse one frame of text off the wire. Returns null for anything malformed. */
export function decodeClientMessage(raw: unknown): ClientMessage | null {
  return decodeWith(ClientMessageSchema, raw);
}

export function decodeServerMessage(raw: unknown): ServerMessage | null {
  return decodeWith(ServerMessageSchema, raw);
}

function decodeWith<T>(schema: z.ZodType<T>, raw: unknown): T | null {
  if (typeof raw !== "string") return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = schema.safeParse(json);
  return result.success ? result.data : null;
}
