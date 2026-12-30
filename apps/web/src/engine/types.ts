export type EngineScore = { type: "cp"; value: number } | { type: "mate"; value: number };

export interface EngineLine {
  multipv: number;
  depth: number;
  seldepth: number;
  score: EngineScore;
  pv: string[];
}

export interface EvalResult {
  fen: string;
  depth: number;
  lines: EngineLine[];
  bestMove: string | null;
  ponder: string | null;
  nodes: number;
  nps: number;
  timeMs: number;
  cancelled?: boolean;
}

export interface EvalOptions {
  depth?: number;
  movetime?: number;
  nodes?: number;
  multipv?: number;
  signal?: AbortSignal;
}
