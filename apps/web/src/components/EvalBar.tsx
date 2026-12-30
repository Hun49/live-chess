import { cn } from "@/lib/utils";

interface EvalBarProps {
  /** White win probability 0..100 */
  winPctWhite: number;
  label: string;
  whiteAhead: boolean;
  /** Show white at the top (board flipped / black at the bottom). */
  flip?: boolean;
  className?: string;
}

export function EvalBar({ winPctWhite, label, whiteAhead, flip = false, className }: EvalBarProps) {
  const pct = Math.max(3, Math.min(97, winPctWhite));
  return (
    <div
      className={cn(
        "relative w-[24px] shrink-0 overflow-hidden rounded-[6px] border border-line-2 sm:w-[26px]",
        className,
      )}
      style={{ background: "var(--lc-eval-black)" }}
      title={`White ${pct.toFixed(0)}% · Black ${(100 - pct).toFixed(0)}%`}
    >
      <div
        className="absolute inset-x-0 transition-[height] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          background: "var(--lc-eval-white)",
          ...(flip ? { top: 0, height: `${pct}%` } : { bottom: 0, height: `${pct}%` }),
        }}
      />
      <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-zinc-500/35" />
      <div
        className={cn(
          "absolute inset-x-0 flex justify-center text-[9px] font-bold tracking-tight tabular-nums",
          whiteAhead ? "text-[#18181b]" : "text-[#ffffff]",
          whiteAhead === !flip ? "bottom-1.5" : "top-1.5",
        )}
      >
        {label}
      </div>
    </div>
  );
}
