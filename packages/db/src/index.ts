import type { D1Database } from "@cloudflare/workers-types";
import { USER_SCOPED_TABLES } from "@repo/shared";
import { Kysely } from "kysely";
import { D1Dialect } from "kysely-d1";

export {
  deleteAdminUser,
  getAdminOverview,
  grantAdminRole,
  insertTelemetryEvent,
  insertUserFeedback,
  isUserAdmin,
  listAdminChessComAccounts,
  listAdminEvents,
  listAdminFeedback,
  listAdminUsers,
  updateFeedbackStatus,
} from "./admin.js";
export type { TelemetryEventInput } from "./admin.js";
export {
  deleteProfileD1,
  getPersonalExplorerD1,
  getRecentGamesBatchD1,
  getSyncedGamePgnD1,
  listProfilesD1,
  listSyncedGamesD1,
  normalizeUsername,
  runScheduledSyncD1,
  setMainProfileD1,
  syncProfileHeadD1,
} from "./chesscom.js";
export {
  consumeApiRateLimit,
  createGameRow,
  deleteDrillRow,
  deleteGameRow,
  deleteWeaknessScanRow,
  getDrillRow,
  getGameRow,
  getWeaknessScanRow,
  harvestDrillRows,
  listDrillRows,
  listGamesByUser,
  listOpeningProgressRows,
  migrateUserOwnedData,
  pingDb,
  recordDrillAttemptRow,
  recordOpeningProgressRow,
  renameGameRow,
  saveWeaknessScanRow,
  serializeDrill,
  serializeGame,
} from "./queries.js";

export type AppKysely = Kysely<Record<string, unknown>>;

export function createKysely(db: D1Database): AppKysely {
  return new Kysely<Record<string, unknown>>({
    dialect: new D1Dialect({ database: db }),
  });
}

export { USER_SCOPED_TABLES };
