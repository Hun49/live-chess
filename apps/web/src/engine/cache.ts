import type { EvalResult } from "./types";

const DB_NAME = "livechess-engine-cache";
const STORE = "evals";
const TAG = "sf19-v2";
const MAX_MEM_ENTRIES = 600;
const MAX_IDB_ENTRIES = 4000;

/** Normalize FEN to the first 4 fields so transpositions hit cache across games. */
function normalizeFen(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  return parts.length >= 4 ? parts.slice(0, 4).join(" ") : fen.trim();
}

function keyFor(fen: string, depth: number, multipv: number): string {
  return `${TAG}|${normalizeFen(fen)}|mpv${multipv}|d${depth}`;
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Bounded LRU memory + IndexedDB cache for Stockfish evaluations.
 * Uses 4-field FEN keys so transpositions share cached evaluations across games.
 */
export class EvalCache {
  private mem = new Map<string, EvalResult>();
  private db: Promise<IDBDatabase | null> | null = null;
  private writesSincePrune = 0;

  private getDb() {
    if (!this.db) this.db = openDb();
    return this.db;
  }

  private setMem(key: string, value: EvalResult) {
    if (this.mem.has(key)) this.mem.delete(key);
    this.mem.set(key, value);
    if (this.mem.size > MAX_MEM_ENTRIES) {
      const oldest = this.mem.keys().next().value;
      if (oldest !== undefined) this.mem.delete(oldest);
    }
  }

  async get(fen: string, depth: number, multipv = 1): Promise<EvalResult | null> {
    const key = keyFor(fen, depth, multipv);
    const hit = this.mem.get(key);
    if (hit) {
      // Refresh LRU position
      this.mem.delete(key);
      this.mem.set(key, hit);
      return hit;
    }
    try {
      const db = await this.getDb();
      if (!db) return null;
      const row = await new Promise<EvalResult | undefined>((resolve) => {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(key);
        req.onsuccess = () => resolve(req.result as EvalResult | undefined);
        req.onerror = () => resolve(undefined);
      });
      if (row && row.lines?.length) {
        this.setMem(key, row);
        return row;
      }
    } catch {
      /* cache is best-effort */
    }
    return null;
  }

  async put(fen: string, depth: number, multipv: number, result: EvalResult): Promise<void> {
    if (!result.lines.length) return;
    const key = keyFor(fen, depth, multipv);
    const value: EvalResult = { ...result, depth, cancelled: false };
    this.setMem(key, value);
    try {
      const db = await this.getDb();
      if (!db) return;
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(value, key);
      if (++this.writesSincePrune >= 80) {
        this.writesSincePrune = 0;
        void this.prune();
      }
    } catch {
      /* best-effort */
    }
  }

  async count(): Promise<number> {
    try {
      const db = await this.getDb();
      if (!db) return this.mem.size;
      return await new Promise<number>((resolve) => {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).count();
        req.onsuccess = () => resolve(req.result || 0);
        req.onerror = () => resolve(this.mem.size);
      });
    } catch {
      return this.mem.size;
    }
  }

  private async prune(): Promise<void> {
    try {
      const db = await this.getDb();
      if (!db) return;
      const total = await this.count();
      if (total <= MAX_IDB_ENTRIES) return;
      let toDelete = total - MAX_IDB_ENTRIES;
      const tx = db.transaction(STORE, "readwrite");
      const req = tx.objectStore(STORE).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor || toDelete <= 0) return;
        cursor.delete();
        toDelete--;
        cursor.continue();
      };
    } catch {
      /* best-effort */
    }
  }

  async clear(): Promise<void> {
    this.mem.clear();
    try {
      const db = await this.getDb();
      if (!db) return;
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE, "readwrite");
        const req = tx.objectStore(STORE).clear();
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
      });
    } catch {
      /* best-effort */
    }
  }
}
