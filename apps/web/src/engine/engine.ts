import type { EngineLine, EngineScore, EvalOptions, EvalResult } from "./types";

export type EngineFlavor = "full" | "single" | "lite";
export type EnginePreference = "auto" | "full" | "lite";

const FLAVORS: Record<EngineFlavor, { js: string; threads: boolean }> = {
  full: { js: "/engine/stockfish-19.js", threads: true },
  single: { js: "/engine/stockfish-19-single.js", threads: false },
  lite: { js: "/engine/stockfish-19-lite-single.js", threads: false },
};

export interface EngineMeta {
  flavor: EngineFlavor;
  multiThread: boolean;
  threads: number;
  hashMb: number;
  name: string;
}

function isConstrainedDevice(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const conn = (navigator as any).connection;
  if (conn?.saveData) return true;
  if (conn?.effectiveType && /2g|3g/.test(conn.effectiveType)) return true;
  const mem = (navigator as any).deviceMemory;
  if (typeof mem === "number" && mem <= 2) return true;
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const narrow = window.innerWidth <= 768;
  return coarse && narrow;
}

/** Auto-pick Lite (1.8 MB) on mobile/constrained connections; Full NNUE on desktop. */
export function pickFlavor(pref: EnginePreference = "auto"): EngineFlavor {
  if (pref === "lite") return "lite";
  const isolated = typeof crossOriginIsolated !== "undefined" && crossOriginIsolated;
  const hasSAB = typeof SharedArrayBuffer !== "undefined";
  if (pref === "full") return isolated && hasSAB ? "full" : "single";
  if (isConstrainedDevice()) return "lite";
  return isolated && hasSAB ? "full" : "single";
}

export function defaultThreads(): number {
  const cores = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 4;
  return Math.max(1, Math.min(12, cores - 1));
}

interface Job {
  fen: string;
  opts: EvalOptions;
  resolve: (r: EvalResult) => void;
  onAbort?: () => void;
}

function emptyResult(fen: string, cancelled: boolean): EvalResult {
  return {
    fen,
    depth: 0,
    lines: [],
    bestMove: null,
    ponder: null,
    nodes: 0,
    nps: 0,
    timeMs: 0,
    cancelled,
  };
}

function parseInfoLine(line: string): EngineLine | null {
  if (!line.startsWith("info ") || line.startsWith("info string")) return null;
  const t = line.split(/\s+/);
  let depth = 0;
  let seldepth = 0;
  let multipv = 1;
  let score: EngineScore | undefined;
  let pv: string[] = [];
  let bound = false;

  for (let i = 1; i < t.length; i++) {
    switch (t[i]) {
      case "depth":
        depth = Number(t[++i]);
        break;
      case "seldepth":
        seldepth = Number(t[++i]);
        break;
      case "multipv":
        multipv = Number(t[++i]);
        break;
      case "score": {
        const type = t[++i];
        const value = Number(t[++i]);
        if (type === "cp" || type === "mate") score = { type, value };
        const next = t[i + 1];
        if (next === "lowerbound" || next === "upperbound") bound = true;
        break;
      }
      case "pv":
        pv = t.slice(i + 1).filter((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m));
        i = t.length;
        break;
      default:
        break;
    }
  }
  if (!depth || !score || pv.length === 0 || bound) return null;
  return { multipv, depth, seldepth, score, pv };
}

/**
 * Thin, queueing wrapper around the stockfish.js worker builds.
 * Only one search runs at a time; further requests wait in a FIFO queue.
 */
export class StockfishEngine {
  readonly flavor: EngineFlavor;
  readonly multiThread: boolean;
  readonly threads: number;
  readonly hashMb: number;
  meta: EngineMeta | null = null;

  private worker: Worker | null = null;
  private ready = false;
  private searching = false;
  private queue: Job[] = [];
  private currentJob: Job | null = null;
  private name = "Stockfish 19";
  private startPromise: Promise<EngineMeta> | null = null;

  private lineMap = new Map<number, EngineLine>();
  private curBestMove: string | null = null;
  private curPonder: string | null = null;
  private curNodes = 0;
  private curNps = 0;
  private curTime = 0;
  private curDepth = 0;
  private curCancelled = false;
  private engineMultiPv = 1;

  constructor(
    flavor: EngineFlavor = pickFlavor(),
    opts: { threads?: number; hashMb?: number } = {},
  ) {
    this.flavor = flavor;
    this.multiThread = FLAVORS[flavor].threads;
    this.threads = this.multiThread ? (opts.threads ?? defaultThreads()) : 1;
    this.hashMb = opts.hashMb ?? 128;
  }

  start(): Promise<EngineMeta> {
    if (this.startPromise) return this.startPromise;
    this.startPromise = new Promise<EngineMeta>((resolve, reject) => {
      let settled = false;
      const fail = (msg: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(msg));
      };
      const timeoutMs = this.flavor === "lite" ? 45_000 : 240_000;
      const timer = setTimeout(() => fail("Stockfish is taking too long to load"), timeoutMs);

      try {
        this.worker = new Worker(FLAVORS[this.flavor].js);
      } catch (e) {
        fail(e instanceof Error ? e.message : "Could not start the engine worker");
        return;
      }

      this.worker.onerror = (ev) => {
        const msg = (ev as ErrorEvent).message || "Engine worker failed to load";
        if (!settled) fail(msg);
        else console.error("[stockfish]", msg);
      };

      this.worker.onmessage = (ev) => {
        const raw = typeof ev.data === "string" ? ev.data : String(ev.data ?? "");
        for (const piece of raw.split(/\r?\n/)) {
          const line = piece.trim();
          if (!line) continue;
          if (line.startsWith("id name ")) this.name = line.slice(8).trim();
          if (line === "uciok") {
            this.send("setoption name Hash value " + this.hashMb);
            if (this.multiThread) this.send("setoption name Threads value " + this.threads);
            this.send("setoption name MultiPV value 1");
            this.engineMultiPv = 1;
            this.send("isready");
            continue;
          }
          if (line === "readyok" && !settled) {
            settled = true;
            clearTimeout(timer);
            this.ready = true;
            this.meta = {
              flavor: this.flavor,
              multiThread: this.multiThread,
              threads: this.threads,
              hashMb: this.hashMb,
              name: this.name.replace(/\s+/g, " ").replace(/^Stockfish\s+/, "Stockfish "),
            };
            resolve(this.meta);
            this.pump();
            continue;
          }
          this.handleLine(line);
        }
      };

      this.send("uci");
    });
    return this.startPromise;
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd);
  }

  private handleLine(line: string) {
    if (line.startsWith("info ")) {
      if (!this.searching) return;
      const nm = / nodes (\d+)/.exec(line);
      if (nm) this.curNodes = Number(nm[1]);
      const nps = / nps (\d+)/.exec(line);
      if (nps) this.curNps = Number(nps[1]);
      const tm = / time (\d+)/.exec(line);
      if (tm) this.curTime = Number(tm[1]);
      const info = parseInfoLine(line);
      if (!info) return;
      if (info.depth > this.curDepth) this.curDepth = info.depth;
      const existing = this.lineMap.get(info.multipv);
      if (!existing || info.depth >= existing.depth) this.lineMap.set(info.multipv, info);
      return;
    }
    if (line.startsWith("bestmove")) {
      const t = line.split(/\s+/);
      const best = t[1] && t[1] !== "(none)" ? t[1] : null;
      const ponderIdx = t.indexOf("ponder");
      const ponder =
        ponderIdx > 0 && t[ponderIdx + 1] && t[ponderIdx + 1] !== "(none)"
          ? t[ponderIdx + 1]
          : null;
      this.curBestMove = best;
      this.curPonder = ponder;
      this.finishSearch();
    }
  }

  private finishSearch() {
    const job = this.currentJob;
    this.currentJob = null;
    this.searching = false;
    if (job) {
      if (job.onAbort && job.opts.signal) {
        job.opts.signal.removeEventListener("abort", job.onAbort);
        job.onAbort = undefined;
      }
      const lines = [...this.lineMap.values()].sort((a, b) => a.multipv - b.multipv);
      job.resolve({
        fen: job.fen,
        depth: this.curDepth,
        lines,
        bestMove: this.curBestMove,
        ponder: this.curPonder,
        nodes: this.curNodes,
        nps: this.curNps,
        timeMs: this.curTime,
        cancelled: this.curCancelled,
      });
    }
    this.pump();
  }

  private pump() {
    if (!this.ready || this.searching) return;
    const job = this.queue.shift();
    if (!job) return;
    this.runJob(job);
  }

  private runJob(job: Job) {
    this.searching = true;
    this.currentJob = job;
    this.lineMap.clear();
    this.curBestMove = null;
    this.curPonder = null;
    this.curNodes = 0;
    this.curNps = 0;
    this.curTime = 0;
    this.curDepth = 0;
    this.curCancelled = false;

    const multipv = Math.max(1, Math.min(10, job.opts.multipv ?? 1));
    if (multipv !== this.engineMultiPv) {
      this.send(`setoption name MultiPV value ${multipv}`);
      this.engineMultiPv = multipv;
    }
    // Track desired MultiPV via engineMultiPv command below
    this.send(`position fen ${job.fen}`);
    if (job.opts.nodes && !job.opts.depth) {
      this.send(`go nodes ${Math.max(1000, Math.round(job.opts.nodes))}`);
    } else if (job.opts.movetime && !job.opts.depth) {
      this.send(`go movetime ${Math.round(job.opts.movetime)}`);
    } else {
      this.send(`go depth ${Math.max(1, Math.round(job.opts.depth ?? 14))}`);
    }
  }

  /** Queue an evaluation. Resolves when this search finishes (or is cancelled). */
  evaluate(fen: string, opts: EvalOptions = {}): Promise<EvalResult> {
    if (opts.signal?.aborted) return Promise.resolve(emptyResult(fen, true));
    return new Promise<EvalResult>((resolve) => {
      const job: Job = { fen, opts, resolve };
      if (opts.signal) {
        const onAbort = () => {
          if (this.currentJob === job) {
            this.cancelCurrent();
            return;
          }
          const idx = this.queue.indexOf(job);
          if (idx >= 0) {
            this.queue.splice(idx, 1);
            job.onAbort = undefined;
            resolve(emptyResult(fen, true));
          }
        };
        job.onAbort = onAbort;
        opts.signal.addEventListener("abort", onAbort, { once: true });
      }
      this.queue.push(job);
      this.pump();
    });
  }

  /** Stop the running search (resolves it early with whatever was found). */
  cancelCurrent() {
    if (!this.searching) return;
    this.curCancelled = true;
    this.send("stop");
  }

  /** Drop every queued (not yet running) search. */
  clearQueue() {
    const dropped = this.queue.splice(0);
    for (const job of dropped) {
      if (job.onAbort && job.opts.signal) {
        job.opts.signal.removeEventListener("abort", job.onAbort);
        job.onAbort = undefined;
      }
      job.resolve(emptyResult(job.fen, true));
    }
  }

  get isSearching() {
    return this.searching;
  }

  get queueLength() {
    return this.queue.length;
  }

  dispose() {
    this.clearQueue();
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
  }
}
