import type { MoveReport } from "@/engine/analysis";
import { CLASS_META } from "@/engine/metrics";
import { cn } from "@/lib/utils";

interface EvalGraphProps {
  whiteWins: number[];
  moves: MoveReport[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
  className?: string;
}

const DOT_CLASSES = new Set(["brilliant", "great", "mistake", "miss", "blunder"]);

export function EvalGraph({
  whiteWins,
  moves,
  currentPly,
  onSelectPly,
  className,
}: EvalGraphProps) {
  const points = whiteWins.length >= 2 ? whiteWins : [50, ...moves.map((m) => m.winPctWhite)];
  if (points.length < 2) return null;

  const W = 400;
  const H = 64;
  const maxIdx = Math.max(1, points.length - 1);
  const xOf = (i: number) => (i / maxIdx) * W;
  const yOf = (win: number) => H - (Math.max(0, Math.min(100, win)) / 100) * H;

  const coords = points.map((w, i) => `${xOf(i).toFixed(1)},${yOf(w).toFixed(1)}`);
  const areaPath = `M 0,${H / 2} L ${coords.join(" L ")} L ${W},${H / 2} Z`;
  const linePath = `M ${coords.join(" L ")}`;
  const cursorX = xOf(Math.max(0, Math.min(maxIdx, currentPly)));

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSelectPly(Math.round(frac * maxIdx));
  };

  return (
    <div
      className={cn("overflow-hidden rounded-lg border border-line", className)}
      style={{ background: "var(--lc-graph-bg)" }}
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="block h-[60px] w-full cursor-pointer"
        onClick={handleClick}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") onSelectPly(Math.min(maxIdx, currentPly + 1));
          if (e.key === "ArrowLeft") onSelectPly(Math.max(0, currentPly - 1));
        }}
        tabIndex={0}
        role="slider"
        aria-valuemin={0}
        aria-valuemax={maxIdx}
        aria-valuenow={Math.max(0, Math.min(maxIdx, currentPly))}
        aria-label="Evaluation graph — click or use arrow keys to jump to any move"
      >
        <path d={areaPath} fill="var(--lc-graph-fill)" fillOpacity="0.22" />
        <line
          x1="0"
          y1={H / 2}
          x2={W}
          y2={H / 2}
          stroke="var(--lc-line-2)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
        <path
          d={linePath}
          fill="none"
          stroke="var(--lc-ink)"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <line x1={cursorX} y1="0" x2={cursorX} y2={H} stroke="var(--lc-primary)" strokeWidth="2" />
        {moves.map((m) => {
          if (!DOT_CLASSES.has(m.classification)) return null;
          const idx = Math.min(maxIdx, m.ply);
          const meta = CLASS_META[m.classification];
          return (
            <circle
              key={m.ply}
              cx={xOf(idx)}
              cy={yOf(points[idx] ?? 50)}
              r={m.classification === "brilliant" ? 4 : 2.8}
              fill={meta.color}
              stroke="var(--lc-bg)"
              strokeWidth="1.1"
            />
          );
        })}
      </svg>
    </div>
  );
}
