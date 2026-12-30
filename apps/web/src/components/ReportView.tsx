import { AlertTriangle, BookOpen, ChevronRight, Sparkles } from "lucide-react";
import type { GameSummary, MoveReport } from "@/engine/analysis";
import { CLASS_META, CLASS_ORDER, type MoveClass } from "@/engine/metrics";
import { cn } from "@/lib/utils";
import { AccuracyRing, ClassBadge } from "./common";

export function isFullSummary(value: unknown): value is GameSummary {
  if (!value || typeof value !== "object") return false;
  const s = value as Partial<GameSummary>;
  return (
    Array.isArray(s.moves) &&
    !!s.accuracy &&
    !!s.players &&
    typeof s.accuracy.w === "number" &&
    typeof s.accuracy.b === "number"
  );
}

interface ReportViewProps {
  analysis: GameSummary;
  userColor?: "w" | "b" | null;
  opponentLabel?: string;
  onJump?: (ply: number) => void;
  onPractice?: () => void;
}

export function moveLabel(m: MoveReport): string {
  return `${m.moveNumber}${m.color === "w" ? "." : "..."} ${m.san}`;
}

export function ReportView({
  analysis,
  userColor = null,
  opponentLabel,
  onJump,
  onPractice,
}: ReportViewProps) {
  const whiteName = userColor === "w" ? "You" : "White";
  const blackName = userColor === "b" ? "You" : opponentLabel || "Black";
  const keyMoves = analysis.keyMoments
    .map((ply) => analysis.moves.find((m) => m.ply === ply))
    .filter(Boolean) as MoveReport[];
  const brilliantMoves = analysis.moves.filter((m) => m.classification === "brilliant");

  return (
    <div className="flex flex-col gap-4">
      <div className="card-2 flex items-center justify-around gap-2 px-4 py-4">
        <div className="flex flex-col items-center gap-1">
          <AccuracyRing
            value={analysis.accuracy.w}
            color="var(--lc-ink)"
            label={whiteName}
            sublabel="White"
          />
          {analysis.players.w.estimatedElo && (
            <span className="chip bg-surface font-mono text-[10px] font-semibold text-ink tabular-nums">
              Est. {analysis.players.w.estimatedElo}
            </span>
          )}
        </div>
        <div className="text-center">
          <div className="section-title">Accuracy</div>
          <div className="mt-0.5 text-[10px] text-faint">harmonic + vol.</div>
        </div>
        <div className="flex flex-col items-center gap-1">
          <AccuracyRing
            value={analysis.accuracy.b}
            color="var(--lc-muted)"
            label={blackName}
            sublabel="Black"
          />
          {analysis.players.b.estimatedElo && (
            <span className="chip bg-surface font-mono text-[10px] font-semibold text-ink tabular-nums">
              Est. {analysis.players.b.estimatedElo}
            </span>
          )}
        </div>
      </div>

      <div>
        <div className="section-title mb-2">Move quality</div>
        <div className="overflow-hidden rounded-lg border border-line bg-surface">
          <div className="grid grid-cols-[1fr_50px_50px] items-center border-b border-line bg-bg-2 px-3 py-1.5 text-[10px] font-semibold tracking-wider text-faint uppercase">
            <span>Category</span>
            <span className="text-center">W</span>
            <span className="text-center">B</span>
          </div>
          {CLASS_ORDER.map((cls: MoveClass) => {
            const meta = CLASS_META[cls];
            const w = analysis.players.w.counts[cls] ?? 0;
            const b = analysis.players.b.counts[cls] ?? 0;
            return (
              <div
                key={cls}
                className={cn(
                  "grid grid-cols-[1fr_50px_50px] items-center border-b border-line/60 px-3 py-1.5 text-[12.5px] last:border-0",
                  w === 0 && b === 0 && "opacity-45",
                )}
              >
                <span className="flex items-center gap-2">
                  <ClassBadge cls={cls} size="sm" />
                  <span className="font-medium text-ink">{meta.label}</span>
                </span>
                <span className="text-center font-semibold tabular-nums text-ink">{w}</span>
                <span className="text-center font-semibold tabular-nums text-ink">{b}</span>
              </div>
            );
          })}
        </div>
      </div>

      {brilliantMoves.length > 0 && (
        <div>
          <div className="section-title mb-2 flex items-center gap-1.5 text-brilliant">
            <Sparkles size={12} /> Brilliant moves
          </div>
          <div className="flex flex-col gap-1.5">
            {brilliantMoves.map((m) => (
              <button
                key={m.ply}
                type="button"
                onClick={() => onJump?.(m.ply)}
                disabled={!onJump}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg border border-brilliant/40 bg-brilliant/8 px-3 py-2 text-left transition-colors",
                  onJump && "cursor-pointer hover:bg-brilliant/14",
                )}
              >
                <ClassBadge cls="brilliant" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[12.5px] font-semibold text-ink">{moveLabel(m)}</span>
                  <span className="block truncate text-[11px] text-muted">
                    {m.color === "w" ? whiteName : blackName} · tactical sacrifice
                  </span>
                </span>
                {onJump && <ChevronRight size={14} className="shrink-0 text-brilliant" />}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="section-title mb-2 flex items-center gap-1.5">
          <AlertTriangle size={12} /> Key moments
        </div>
        {keyMoves.length === 0 ? (
          <div className="rounded-lg border border-line bg-bg-2 px-3.5 py-3 text-[12px] text-muted">
            No major errors in this game.
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {keyMoves.map((m) => (
              <button
                key={m.ply}
                type="button"
                onClick={() => onJump?.(m.ply)}
                disabled={!onJump}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg border border-line bg-surface px-3 py-2 text-left transition-colors",
                  onJump && "cursor-pointer hover:bg-surface-2",
                )}
              >
                <ClassBadge cls={m.classification} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[12.5px] font-semibold text-ink">
                    {moveLabel(m)}{" "}
                    <span className="font-normal text-faint">
                      · {CLASS_META[m.classification].label}
                    </span>
                  </span>
                  <span className="block truncate text-[11px] text-muted">
                    {m.bestMoveSan && m.bestMoveSan !== m.san ? `Best: ${m.bestMoveSan} · ` : ""}
                    {Math.round(m.loss)}% win loss
                  </span>
                </span>
                {onJump && <ChevronRight size={14} className="shrink-0 text-faint" />}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-faint">
        {analysis.opening && (
          <span className="chip">
            <BookOpen size={11} />
            {analysis.opening.eco} · {analysis.opening.name}
          </span>
        )}
        <span className="chip">Depth {analysis.depth}</span>
        <span className="chip">{analysis.moves.length} moves</span>
      </div>

      {onPractice && (
        <button type="button" className="btn-primary w-full" onClick={onPractice}>
          Train against this level
        </button>
      )}
    </div>
  );
}
