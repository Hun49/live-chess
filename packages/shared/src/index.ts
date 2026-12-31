import { z } from "zod";

export const ERROR_CODES = [
  "BAD_REQUEST",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "PAYLOAD_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE",
  "RATE_LIMITED",
  "BAD_GATEWAY",
  "INTERNAL",
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    requestId: z.string().optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

export const healthResponseSchema = z.object({
  ok: z.literal(true),
  runtime: z.string(),
  engine: z.string(),
  db: z.boolean(),
  time: z.number(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const USER_SCOPED_TABLES = [
  "games",
  "chesscom_profiles",
  "chesscom_archives",
  "chesscom_games",
  "opening_progress",
  "blunder_drills",
  "weakness_scans",
] as const;

export const MAX_PGN_LENGTH = 400_000;
export const MAX_SUMMARY_LENGTH = 900_000;

export const chessComUsernameSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{2,32}$/, "Use 2–32 letters, numbers, underscores, or hyphens.");

export const idParamSchema = z.object({
  id: z.string().trim().min(1).max(128),
});

export const usernameParamSchema = z.object({
  username: chessComUsernameSchema,
});

export const colorSchema = z.enum(["w", "b"]);
export const gameTypeSchema = z.enum(["training", "analysis"]);
export const drillCategorySchema = z.enum([
  "hanging",
  "tactics",
  "opening",
  "endgame",
  "conversion",
  "time",
]);
export const drillClassSchema = z.enum(["blunder", "miss", "mistake"]);
export const timeClassSchema = z.enum(["rapid", "blitz", "bullet", "daily"]);

export const createGameSchema = z.object({
  type: gameTypeSchema.default("training"),
  title: z.string().trim().min(1).max(140).default("Untitled game"),
  pgn: z.string().trim().min(1, "PGN cannot be empty.").max(MAX_PGN_LENGTH, "PGN is too large."),
  result: z.string().trim().max(12).optional(),
  userColor: colorSchema.nullable().optional(),
  bandId: z.string().trim().max(32).nullable().optional(),
  bandLabel: z.string().trim().max(64).nullable().optional(),
  summary: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type CreateGameInput = z.infer<typeof createGameSchema>;

export const renameGameSchema = z.object({
  title: z.string().trim().min(1, "Title cannot be empty.").max(140),
});
export type RenameGameInput = z.infer<typeof renameGameSchema>;

export const gameListItemSchema = z.object({
  id: z.string(),
  type: gameTypeSchema,
  title: z.string(),
  result: z.string().nullable(),
  userColor: colorSchema.nullable(),
  bandId: z.string().nullable(),
  bandLabel: z.string().nullable(),
  summary: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.number(),
  pgnLen: z.number().optional(),
});
export type SharedGameListItem = z.infer<typeof gameListItemSchema>;

export const savedGameSchema = gameListItemSchema.extend({
  pgn: z.string(),
});

export const chessComSyncSchema = z.object({
  username: chessComUsernameSchema,
});

export const chessComGamesQuerySchema = z.object({
  username: chessComUsernameSchema,
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).max(50_000).optional(),
  timeClass: timeClassSchema.optional(),
});

export const chessComGameQuerySchema = z.object({
  username: chessComUsernameSchema,
  gameId: z.string().trim().min(1).max(64),
});

export const explorerQuerySchema = z.object({
  username: chessComUsernameSchema.optional(),
  side: z.enum(["all", "w", "b"]).optional(),
  moves: z.string().max(400).optional(),
});

export const gamesBatchQuerySchema = z.object({
  username: chessComUsernameSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const openingProgressInputSchema = z.object({
  openingKey: z.string().trim().min(1).max(200),
  eco: z.string().trim().max(12).nullable().optional(),
  name: z.string().trim().min(1).max(180),
  correct: z.boolean(),
  mastered: z.boolean().optional(),
});
export type OpeningProgressInput = z.infer<typeof openingProgressInputSchema>;

export const harvestDrillItemSchema = z.object({
  ply: z.number().int().min(1).max(600),
  fenBefore: z.string().trim().min(10).max(120),
  playedSan: z.string().trim().min(1).max(16),
  playedUci: z.string().trim().max(8).default(""),
  bestSan: z.string().trim().min(1).max(16),
  bestUci: z
    .string()
    .trim()
    .regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/),
  color: colorSchema,
  classification: drillClassSchema,
  winLoss: z.number().min(0).max(100),
  category: drillCategorySchema.optional(),
});

export const harvestDrillsSchema = z.object({
  gameId: z.string().trim().max(64).nullable().optional(),
  source: z.enum(["analysis", "training", "chesscom"]).default("analysis"),
  title: z.string().trim().min(1).max(140).default("Game"),
  openingName: z.string().trim().max(160).nullable().optional(),
  items: z.array(harvestDrillItemSchema).max(40),
});
export type HarvestDrillsInput = z.infer<typeof harvestDrillsSchema>;

export const drillAttemptSchema = z.object({
  correct: z.boolean(),
});

const phaseStatSchema = z.object({
  moves: z.number().int().min(0),
  accSum: z.number().min(0),
  lossSum: z.number().min(0),
  mistakes: z.number().int().min(0),
  blunders: z.number().int().min(0),
  misses: z.number().int().min(0),
});

const colorStatSchema = z.object({
  games: z.number().int().min(0),
  wins: z.number().int().min(0),
  draws: z.number().int().min(0),
  losses: z.number().int().min(0),
  accSum: z.number().min(0),
});

const openingStatSchema = z.object({
  name: z.string().min(1).max(160),
  games: z.number().int().min(0),
  wins: z.number().int().min(0),
  draws: z.number().int().min(0),
  losses: z.number().int().min(0),
  mistakes: z.number().int().min(0),
});

const recentAccPointSchema = z.object({
  label: z.string().min(1).max(140),
  acc: z.number().min(0).max(100),
  result: z.enum(["win", "draw", "loss"]),
});

export const weaknessReportSchema = z.object({
  gamesScanned: z.number().int().min(0).max(10_000),
  totalUserMoves: z.number().int().min(0).max(1_000_000),
  avgAccuracy: z.number().min(0).max(100),
  buckets: z.object({
    hanging: z.number().int().min(0),
    tactics: z.number().int().min(0),
    opening: z.number().int().min(0),
    conversion: z.number().int().min(0),
    endgame: z.number().int().min(0),
    time: z.number().int().min(0),
  }),
  endgameAccSum: z.number().min(0),
  endgameGames: z.number().int().min(0),
  accSum: z.number().min(0),
  phaseStats: z
    .object({
      opening: phaseStatSchema,
      middlegame: phaseStatSchema,
      endgame: phaseStatSchema,
    })
    .optional(),
  colorStats: z
    .object({
      w: colorStatSchema,
      b: colorStatSchema,
    })
    .optional(),
  results: z
    .object({
      wins: z.number().int().min(0),
      draws: z.number().int().min(0),
      losses: z.number().int().min(0),
    })
    .optional(),
  conversion: z
    .object({
      opportunities: z.number().int().min(0),
      converted: z.number().int().min(0),
      blown: z.number().int().min(0),
    })
    .optional(),
  topOpenings: z.array(openingStatSchema).max(16).optional(),
  recentAccs: z.array(recentAccPointSchema).max(20).optional(),
  totalMistakes: z.number().int().min(0).optional(),
  totalBlunders: z.number().int().min(0).optional(),
  totalMisses: z.number().int().min(0).optional(),
});

export const saveWeaknessScanSchema = z.object({
  username: chessComUsernameSchema,
  targetCount: z.number().int().min(1).max(100).default(100),
  scannedIds: z.array(z.string().trim().min(1).max(64)).max(200),
  report: weaknessReportSchema.nullable(),
});

export const weaknessQuerySchema = z.object({
  username: chessComUsernameSchema.optional(),
});

export const authSignUpSchema = z.object({
  name: z.string().trim().min(1, "Enter a display name.").max(64),
  email: z.email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128),
});

export const authSignInSchema = z.object({
  email: z.email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password.").max(128),
});

export const telemetryEventTypeSchema = z.enum([
  "page_view",
  "interaction",
  "engine",
  "tts",
  "error",
  "sync",
  "analysis",
  "drill",
  "opening",
]);

export const telemetryLevelSchema = z.enum(["info", "warn", "error"]);

export const telemetryEventSchema = z.object({
  eventType: telemetryEventTypeSchema,
  level: telemetryLevelSchema.default("info"),
  name: z.string().trim().min(1).max(120),
  route: z.string().trim().max(160).optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
  viewport: z.string().trim().max(32).optional(),
});
export type TelemetryEventPayload = z.infer<typeof telemetryEventSchema>;

export const feedbackCategorySchema = z.enum(["bug", "ux", "idea", "general"]);
export const feedbackStatusSchema = z.enum(["open", "reviewed", "resolved"]);

export const feedbackInputSchema = z.object({
  category: feedbackCategorySchema.default("general"),
  rating: z.number().int().min(1).max(5).nullable().optional(),
  message: z.string().trim().min(3, "Share a quick note (min 3 characters).").max(2000),
  route: z.string().trim().max(160).optional(),
});
export type FeedbackInput = z.infer<typeof feedbackInputSchema>;

export const feedbackStatusUpdateSchema = z.object({
  status: feedbackStatusSchema,
});

export const adminEventsQuerySchema = z.object({
  level: telemetryLevelSchema.optional(),
  eventType: telemetryEventTypeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export const adminFeedbackQuerySchema = z.object({
  status: feedbackStatusSchema.optional(),
});
