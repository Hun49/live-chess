import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Crown,
  ShieldAlert,
  Sparkles,
  Swords,
  Target,
  TrendingDown,
  TrendingUp,
  Zap,
} from "lucide-react";
import { useMemo } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ProgressBar } from "@/components/common";
import type { BlunderDrillItem, DrillCategory, WeaknessReport } from "@/lib/api";
import { buildPlayerInsights } from "@/lib/weakness";
import { cn } from "@/lib/utils";

interface PlayerInsightsViewProps {
  report: WeaknessReport | null;
  drills: BlunderDrillItem[];
  onDrillCategory: (cat: DrillCategory | "all") => void;
  onOpenStarter: () => void;
}

const CAT_ICONS: Record<DrillCategory, typeof Target> = {
  hanging: ShieldAlert,
  tactics: Zap,
  opening: Target,
  conversion: Crown,
  endgame: Swords,
  time: Clock,
};

function statusTone(status: "strong" | "solid" | "needs_work" | "weak" | "empty"): {
  bar: string;
  text: string;
  badge: string;
} {
  if (status === "strong") return { bar: "bg-primary", text: "text-primary-2", badge: "Strong" };
  if (status === "solid") return { bar: "bg-primary/70", text: "text-ink", badge: "Solid" };
  if (status === "needs_work") return { bar: "bg-warn", text: "text-warn", badge: "Needs work" };
  if (status === "weak") return { bar: "bg-danger", text: "text-danger", badge: "Focus" };
  return { bar: "bg-surface-3", text: "text-faint", badge: "—" };
}

export function PlayerInsightsView({
  report,
  drills,
  onDrillCategory,
  onOpenStarter,
}: PlayerInsightsViewProps) {
  const navigate = useNavigate();
  const insights = useMemo(() => buildPlayerInsights(report, drills), [report, drills]);
  const hasScan = insights.gamesScanned > 0;
  const totalBlunders = report?.totalBlunders ?? null;
  const blundersPerGame =
    totalBlunders !== null && insights.gamesScanned > 0
      ? (totalBlunders / insights.gamesScanned).toFixed(1)
      : null;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* Top KPI summary */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="card min-w-0 p-3.5 sm:p-4">
          <div className="text-[10px] font-bold tracking-wider text-faint uppercase">
            Games scanned
          </div>
          <div className="mt-1 text-2xl font-extrabold text-ink tabular-nums">
            {insights.gamesScanned}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-muted">
            {insights.results
              ? `${insights.results.wins}W · ${insights.results.draws}D · ${insights.results.losses}L`
              : "Up to last 100 games"}
          </div>
        </div>

        <div className="card min-w-0 p-3.5 sm:p-4">
          <div className="text-[10px] font-bold tracking-wider text-faint uppercase">
            Avg accuracy
          </div>
          <div className="mt-1 text-2xl font-extrabold text-ink tabular-nums">
            {hasScan ? `${report?.avgAccuracy ?? 0}%` : "—"}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-muted">
            {insights.winPct !== null ? `${insights.winPct}% win rate` : "Stockfish verified"}
          </div>
        </div>

        <div className="card min-w-0 p-3.5 sm:p-4">
          <div className="text-[10px] font-bold tracking-wider text-faint uppercase">
            Win conversion
          </div>
          <div
            className={cn(
              "mt-1 text-2xl font-extrabold tabular-nums",
              insights.conversionRate === null
                ? "text-faint"
                : insights.conversionRate >= 70
                  ? "text-primary-2"
                  : insights.conversionRate >= 50
                    ? "text-warn"
                    : "text-danger",
            )}
          >
            {insights.conversionRate !== null ? `${insights.conversionRate}%` : "—"}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-muted">
            {insights.conversion
              ? `${insights.conversion.converted}/${insights.conversion.opportunities} won from +3`
              : `${report?.buckets.conversion ?? 0} blown wins`}
          </div>
        </div>

        <div className="card min-w-0 p-3.5 sm:p-4">
          <div className="text-[10px] font-bold tracking-wider text-faint uppercase">
            {blundersPerGame !== null ? "Blunders / game" : "Personal drills"}
          </div>
          <div className="mt-1 text-2xl font-extrabold text-ink tabular-nums">
            {blundersPerGame !== null ? blundersPerGame : drills.length}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-muted">
            {blundersPerGame !== null
              ? `${report?.totalBlunders ?? 0} blunders · ${report?.totalMistakes ?? 0} mistakes`
              : `${drills.filter((d) => !d.mastered).length} active to fix`}
          </div>
        </div>
      </div>

      {/* Priority coaching banner */}
      <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="text-[10.5px] font-bold tracking-wider text-primary-2 uppercase">
            Recommended next move
          </div>
          <p className="mt-0.5 text-[13px] font-medium text-ink">{insights.recommendedText}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {insights.recommendedCategory ? (
            <button
              type="button"
              className="btn-primary px-3.5 py-2 text-xs"
              onClick={() => onDrillCategory(insights.recommendedCategory!)}
            >
              Start targeted drills <ArrowRight size={13} />
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary px-3.5 py-2 text-xs"
              onClick={onOpenStarter}
            >
              <Sparkles size={13} /> Open Starter Pack
            </button>
          )}
        </div>
      </div>

      {/* Strengths & Weaknesses side by side */}
      {hasScan && (
        <div className="grid gap-3 md:grid-cols-2">
          <section className="card min-w-0 p-4">
            <div className="mb-3 flex items-center gap-2">
              <TrendingUp size={15} className="text-primary" />
              <h3 className="text-[13.5px] font-bold text-ink">Your strengths</h3>
            </div>
            {insights.strengths.length === 0 ? (
              <p className="text-xs text-muted">
                Scan more games to surface consistent strong phases and edges.
              </p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {insights.strengths.map((s) => (
                  <li key={s.id} className="rounded-lg border border-line bg-bg-2 px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-ink">{s.title}</span>
                      <span className="shrink-0 font-mono text-[11.5px] font-bold text-primary-2 tabular-nums">
                        {s.metric}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{s.detail}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card min-w-0 p-4">
            <div className="mb-3 flex items-center gap-2">
              <TrendingDown size={15} className="text-danger" />
              <h3 className="text-[13.5px] font-bold text-ink">Weaknesses to fix</h3>
            </div>
            {insights.weaknesses.length === 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-line bg-bg-2 px-3 py-3 text-xs text-muted">
                <CheckCircle2 size={15} className="shrink-0 text-primary" />
                No major recurring leaks detected in this sample.
              </div>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {insights.weaknesses.map((w) => (
                  <li key={w.id} className="rounded-lg border border-line bg-bg-2 px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-ink">{w.title}</span>
                      <span className="shrink-0 font-mono text-[11.5px] font-bold text-danger tabular-nums">
                        {w.metric}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{w.detail}</p>
                    {w.drillCategory && (
                      <button
                        type="button"
                        onClick={() => onDrillCategory(w.drillCategory!)}
                        className="mt-2 inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-primary-2 hover:underline"
                      >
                        {w.actionLabel ?? "Drill this weakness"} <ArrowRight size={11} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* Phase Performance + Color Split & Trend */}
      {hasScan && insights.hasDetailedStats && (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <section className="card min-w-0 p-4">
            <h3 className="mb-3 text-[13.5px] font-bold text-ink">Accuracy by game phase</h3>
            <div className="flex flex-col gap-3">
              {insights.phaseBreakdown.map((p) => {
                const tone = statusTone(p.status);
                return (
                  <button
                    key={p.phase}
                    type="button"
                    onClick={() => onDrillCategory(p.drillCategory)}
                    className="group cursor-pointer rounded-lg border border-line bg-bg-2 p-3 text-left transition-colors hover:border-line-2 hover:bg-surface-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[12.5px] font-bold text-ink">{p.label}</span>
                        <span className={cn("text-[10.5px] font-semibold", tone.text)}>
                          {tone.badge}
                        </span>
                      </div>
                      <span className="font-mono text-[13px] font-extrabold text-ink tabular-nums">
                        {p.accuracy !== null ? `${p.accuracy}%` : "—"}
                      </span>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3">
                      <div
                        className={cn("h-full rounded-full transition-all", tone.bar)}
                        style={{ width: `${p.accuracy ?? 0}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-faint">
                      <span>
                        {p.moves} {p.moves === 1 ? "move" : "moves"} · {p.blunders}{" "}
                        {p.blunders === 1 ? "blunder" : "blunders"} · {p.mistakes}{" "}
                        {p.mistakes === 1 ? "mistake" : "mistakes"}
                        {p.misses > 0 ? ` · ${p.misses} ${p.misses === 1 ? "miss" : "misses"}` : ""}
                      </span>
                      <span className="font-medium text-primary-2 group-hover:underline">
                        Drill →
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="flex min-w-0 flex-col gap-3">
            {insights.colorSplit && (
              <div className="card min-w-0 p-4">
                <h3 className="mb-3 text-[13.5px] font-bold text-ink">White vs Black</h3>
                <div className="flex flex-col gap-2.5">
                  {(
                    [
                      ["White", insights.colorSplit.w, "bg-white border border-line-2"],
                      ["Black", insights.colorSplit.b, "bg-ink border border-line"],
                    ] as const
                  ).map(([label, stat, swatch]) => (
                    <div key={label} className="rounded-lg border border-line bg-bg-2 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2 text-[12px]">
                        <span className="flex items-center gap-2 font-semibold text-ink">
                          <span className={cn("h-3 w-3 rounded-sm", swatch)} />
                          {label}
                          <span className="font-normal text-faint">({stat.games})</span>
                        </span>
                        <span className="font-mono font-bold text-ink tabular-nums">
                          {stat.winPct !== null ? `${stat.winPct}% wins` : "—"}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[10.5px] text-muted tabular-nums">
                        <span>
                          {stat.wins}W · {stat.draws}D · {stat.losses}L
                        </span>
                        <span>{stat.accuracy !== null ? `${stat.accuracy}% acc` : "—"}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {report?.recentAccs && report.recentAccs.length > 0 && (
              <div className="card min-w-0 p-4">
                <h3 className="mb-2.5 text-[13.5px] font-bold text-ink">
                  Recent accuracy ({report.recentAccs.length})
                </h3>
                <div
                  className="flex h-24 items-end gap-1"
                  role="img"
                  aria-label="Recent game accuracy bars"
                >
                  {report.recentAccs.map((pt, i) => (
                    <div
                      key={`${pt.label}-${i}`}
                      title={`${pt.label}: ${pt.acc}% (${pt.result})`}
                      className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                    >
                      <div
                        className={cn(
                          "w-full rounded-t-sm transition-all",
                          pt.result === "win"
                            ? "bg-primary"
                            : pt.result === "draw"
                              ? "bg-muted/60"
                              : "bg-danger/80",
                        )}
                        style={{ height: `${Math.max(10, pt.acc)}%` }}
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex items-center justify-between text-[10px] text-faint">
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-primary" /> Win
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-muted/60" /> Draw
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-danger/80" /> Loss
                  </span>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Interactive Weakness Category Picker */}
      <section className="card min-w-0 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13.5px] font-bold text-ink">Choose a weakness to drill</h3>
            <p className="text-[11.5px] text-muted">
              Select any theme to practice your own past mistakes until you master them.
            </p>
          </div>
          <button
            type="button"
            className="btn-soft px-3 py-1.5 text-[11.5px]"
            onClick={() => onDrillCategory("all")}
          >
            Drill all ({drills.length})
          </button>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {insights.categorySummaries.map(
            ({ meta, total, due, mastered, masteredPct, bucketHits }) => {
              const Icon = CAT_ICONS[meta.key];
              return (
                <button
                  key={meta.key}
                  type="button"
                  onClick={() => onDrillCategory(meta.key)}
                  className="flex min-w-0 cursor-pointer flex-col rounded-xl border border-line bg-bg-2 p-3.5 text-left transition-colors hover:border-line-2 hover:bg-surface-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2 text-[13px] font-bold text-ink">
                      <Icon size={15} className={cn("shrink-0", meta.tone)} />
                      <span className="truncate">{meta.label}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[12px] font-extrabold text-ink tabular-nums">
                      {total}
                    </span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-muted">
                    {meta.hint}
                  </p>
                  <div className="mt-auto pt-3">
                    <div className="mb-1 flex items-center justify-between text-[10.5px] text-faint tabular-nums">
                      <span>{due > 0 ? `${due} due` : `${bucketHits} scanned hits`}</span>
                      <span>
                        {mastered}/{total} mastered
                      </span>
                    </div>
                    <ProgressBar value={masteredPct} />
                  </div>
                </button>
              );
            },
          )}
        </div>
      </section>

      {/* Opening Trouble Spots */}
      {insights.troubleOpenings.length > 0 && (
        <section className="card min-w-0 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen size={15} className="text-info" />
              <h3 className="text-[13.5px] font-bold text-ink">Opening trouble spots</h3>
            </div>
            <button
              type="button"
              className="btn-soft px-3 py-1.5 text-[11.5px]"
              onClick={() => void navigate({ to: "/openings" })}
            >
              Open trainer <ArrowRight size={12} />
            </button>
          </div>
          <div className="divide-y divide-line">
            {insights.troubleOpenings.map((o) => (
              <button
                key={o.name}
                type="button"
                onClick={() => onDrillCategory("opening")}
                className="flex w-full cursor-pointer items-center justify-between gap-3 py-2.5 text-left transition-colors hover:bg-surface-2/60"
              >
                <div className="min-w-0">
                  <div className="truncate text-[12.5px] font-semibold text-ink">{o.name}</div>
                  <div className="text-[11px] text-faint tabular-nums">
                    {o.games} games · {o.wins}W-{o.draws}D-{o.losses}L · {o.mistakes} errors
                  </div>
                </div>
                <span
                  className={cn(
                    "shrink-0 font-mono text-[12px] font-bold tabular-nums",
                    o.lossPct >= 60 ? "text-danger" : o.lossPct >= 40 ? "text-warn" : "text-muted",
                  )}
                >
                  {o.lossPct}% L
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
