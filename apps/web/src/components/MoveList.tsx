import { useEffect, useRef } from "react";
import type { MoveClass } from "@/engine/metrics";
import { cn } from "@/lib/utils";
import { ClassBadge } from "./common";

interface MoveListProps {
  sanMoves: string[];
  currentPly?: number;
  onSelect?: (ply: number) => void;
  classes?: Array<MoveClass | null | undefined>;
  autoScroll?: boolean;
  className?: string;
}

export function MoveList({
  sanMoves,
  currentPly = -1,
  onSelect,
  classes,
  autoScroll = true,
  className,
}: MoveListProps) {
  const currentRef = useRef<HTMLButtonElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!autoScroll) return;
    const container = scrollRef.current;
    const el = currentRef.current;
    if (container && el) {
      // Scroll ONLY inside the move list container (never yank the outer page scroll!).
      const top = el.offsetTop - container.offsetTop;
      const bottom = top + el.offsetHeight;
      if (top < container.scrollTop) container.scrollTop = top - 6;
      else if (bottom > container.scrollTop + container.clientHeight)
        container.scrollTop = bottom - container.clientHeight + 6;
    } else if (container) {
      container.scrollTop = 0;
    }
  }, [currentPly, autoScroll]);

  if (!sanMoves.length) {
    return (
      <div className={cn("px-4 py-8 text-center text-[12px] text-faint", className)}>
        No moves yet.
      </div>
    );
  }

  const rows: Array<{
    no: number;
    white?: { san: string; ply: number };
    black?: { san: string; ply: number };
  }> = [];
  for (let i = 0; i < sanMoves.length; i += 2) {
    rows.push({
      no: i / 2 + 1,
      white: { san: sanMoves[i], ply: i + 1 },
      black: i + 1 < sanMoves.length ? { san: sanMoves[i + 1], ply: i + 2 } : undefined,
    });
  }

  const renderCell = (move: { san: string; ply: number } | undefined) => {
    if (!move) return <div className="flex-1" />;
    const active = currentPly === move.ply;
    const cls = classes?.[move.ply - 1] ?? null;
    return (
      <button
        ref={active ? currentRef : undefined}
        type="button"
        onClick={() => onSelect?.(move.ply)}
        disabled={!onSelect}
        className={cn(
          "flex flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-left text-[12.5px] font-medium",
          onSelect && !active && "cursor-pointer transition-colors hover:bg-surface-2",
          onSelect && active && "cursor-pointer",
          active ? "bg-ink font-semibold text-bg" : "text-ink",
        )}
      >
        <span className="tabular-nums">{move.san}</span>
        {cls && <ClassBadge cls={cls} size="sm" />}
      </button>
    );
  };

  return (
    <div ref={scrollRef} className={cn("h-full overflow-y-auto px-2 py-1", className)}>
      {rows.map((row) => (
        <div
          key={row.no}
          className="flex items-center gap-1 border-b border-line/60 py-0.5 last:border-0"
        >
          <span className="w-7 shrink-0 pl-1.5 font-mono text-[10.5px] font-medium text-faint tabular-nums">
            {row.no}.
          </span>
          {renderCell(row.white)}
          {renderCell(row.black)}
        </div>
      ))}
    </div>
  );
}
