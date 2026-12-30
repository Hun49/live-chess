import {
  AlertTriangle,
  Clock,
  Crown,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  Swords,
  Target,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ProgressBar, Spinner } from "@/components/common";
import { useEngine } from "@/context/EngineContext";
import { useToast } from "@/context/ToastContext";
import { api, type ChessComProfile, type DrillCategory, type WeaknessReport } from "@/lib/api";
import { emptyWeaknessReport, runWeaknessScan } from "@/lib/weakness-scanner";
import { cn } from "@/lib/utils";

interface WeaknessScannerPanelProps {
  onSelectCategory: (cat: DrillCategory | "all") => void;
  onDrillsUpdated: () => void;
}

const BUCKET_META: Array<{
  key: keyof WeaknessReport["buckets"];
  label: string;
  cat?: DrillCategory;
  icon: typeof Target;
  tone: string;
}> = [
  {
    key: "hanging",
    label: "Hanging pieces",
    cat: "hanging",
    icon: ShieldAlert,
    tone: "text-danger",
  },
  { key: "tactics", label: "Missed tactics", cat: "tactics", icon: Zap, tone: "text-warn" },
  { key: "opening", label: "Opening leaks", cat: "opening", icon: Target, tone: "text-info" },
  { key: "conversion", label: "Blown wins (+3)", icon: Crown, tone: "text-brilliant" },
  { key: "endgame", label: "Endgame slips", cat: "endgame", icon: Swords, tone: "text-primary-2" },
  { key: "time", label: "Time trouble (<60s)", cat: "time", icon: Clock, tone: "text-muted" },
];

export function WeaknessScannerPanel({
  onSelectCategory,
  onDrillsUpdated,
}: WeaknessScannerPanelProps) {
  const { engine, getAnalysisPool, cache, status: engineStatus } = useEngine();
  const { toast } = useToast();

  const [profiles, setProfiles] = useState<ChessComProfile[]>([]);
  const [username, setUsername] = useState("");
  const [scannedIds, setScannedIds] = useState<string[]>([]);
  const [report, setReport] = useState<WeaknessReport | null>(null);
  const [availableCount, setAvailableCount] = useState(0);
  const [running, setRunning] = useState(false);
  const [currentTitle, setCurrentTitle] = useState("");
  const [addedCount, setAddedCount] = useState(0);
  const stopRef = useRef(false);

  const loadState = useCallback(async (u?: string) => {
    try {
      const pRes = await api.listChessComProfiles();
      setProfiles(pRes.profiles);
      const chosen = u || (pRes.profiles.find((p) => p.isMain) ?? pRes.profiles[0])?.username || "";
      setUsername(chosen);
      if (!chosen) return;
      const [scan, batch] = await Promise.all([
        api.getWeaknessScan(chosen),
        api.getGamesBatch(chosen, 100),
      ]);
      setScannedIds(scan.scannedIds);
      setReport(scan.report);
      setAvailableCount(batch.games.length);
    } catch {
      /* offline */
    }
  }, []);

  useEffect(() => {
    void loadState();
    return () => {
      stopRef.current = true;
    };
  }, [loadState]);

  const startScan = async () => {
    if (!username || !engine || engineStatus !== "ready") {
      toast("Engine or Chess.com profile not ready", "info");
      return;
    }
    stopRef.current = false;
    setRunning(true);
    setAddedCount(0);
    try {
      const batch = await api.getGamesBatch(username, 100);
      setAvailableCount(batch.games.length);
      if (!batch.games.length) {
        toast("Sync Chess.com games first", "info");
        setRunning(false);
        return;
      }
      const pool = await getAnalysisPool().catch(() => [engine]);
      const result = await runWeaknessScan({
        username,
        games: batch.games,
        scannedIds,
        initialReport: report,
        engine,
        extraEngines: pool.slice(1),
        cache,
        shouldStop: () => stopRef.current,
        onUpdate: (u) => {
          setCurrentTitle(u.currentTitle);
          setReport(u.report);
          setAddedCount(u.addedDrills);
          setScannedIds((prev) => (u.done > prev.length ? [...prev] : prev));
        },
      });
      setScannedIds(result.scannedIds);
      setReport(result.report);
      onDrillsUpdated();
      if (!stopRef.current) {
        toast(`100-game scan complete — ${result.addedDrills} new drills harvested!`, "success");
      }
    } finally {
      setRunning(false);
      setCurrentTitle("");
    }
  };

  const pauseScan = () => {
    stopRef.current = true;
    setRunning(false);
  };

  const resetScan = async () => {
    if (!username) return;
    stopRef.current = true;
    setRunning(false);
    await api.resetWeaknessScan(username).catch(() => undefined);
    setScannedIds([]);
    setReport(null);
    setAddedCount(0);
    toast("Scan progress reset", "info");
  };

  if (profiles.length === 0) {
    return null;
  }

  const shownReport = report ?? emptyWeaknessReport();
  const maxBucket = Math.max(1, ...Object.values(shownReport.buckets));
  const doneCount = Math.min(availableCount, scannedIds.length);
  const pct = availableCount ? (doneCount / availableCount) * 100 : 0;

  return (
    <div className="card mb-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <AlertTriangle size={14} className="text-warn" />
            <h2 className="text-[14px] font-bold text-ink">Last 100 Games Weakness Scan</h2>
            {profiles.length > 1 && (
              <select
                id="weakness-profile"
                name="weakness-profile"
                className="input w-auto py-1 text-[11.5px]"
                value={username}
                disabled={running}
                onChange={(e) => void loadState(e.target.value)}
              >
                {profiles.map((p) => (
                  <option key={p.username} value={p.username}>
                    {p.displayName} {p.isMain ? "(Main)" : ""}
                  </option>
                ))}
              </select>
            )}
          </div>
          <p className="mt-0.5 text-[11.5px] text-muted">
            {running
              ? `Scanning: ${currentTitle} (${doneCount}/${availableCount} done · ${addedCount} new drills)`
              : report
                ? `${report.gamesScanned} games scanned · ${report.avgAccuracy}% avg accuracy · click any bucket to drill it`
                : `Scans your last ${availableCount} synced games in the background (50k nodes + turning-point deepening).`}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {running ? (
            <button type="button" className="btn-soft px-3 py-1.5 text-xs" onClick={pauseScan}>
              <Pause size={13} /> Pause
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary px-3.5 py-1.5 text-xs"
              onClick={() => void startScan()}
              disabled={engineStatus !== "ready" || availableCount === 0}
            >
              {engineStatus !== "ready" ? (
                <Spinner size={12} />
              ) : (
                <Play size={12} fill="currentColor" />
              )}
              {doneCount > 0 && doneCount < availableCount
                ? "Resume scan"
                : doneCount >= availableCount && availableCount > 0
                  ? "Rescan new"
                  : `Scan ${availableCount} games`}
            </button>
          )}
          {doneCount > 0 && !running && (
            <button
              type="button"
              className="icon-btn h-8 w-8"
              onClick={() => void resetScan()}
              title="Reset scan"
              aria-label="Reset scan"
            >
              <RotateCcw size={13} />
            </button>
          )}
        </div>
      </div>

      {(running || doneCount > 0) && (
        <div className="mt-3">
          <ProgressBar value={pct} />
        </div>
      )}

      {report && report.gamesScanned > 0 && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {BUCKET_META.map((b) => {
            const val = shownReport.buckets[b.key];
            const Icon = b.icon;
            return (
              <button
                key={b.key}
                type="button"
                disabled={!b.cat}
                onClick={() => b.cat && onSelectCategory(b.cat)}
                className={cn(
                  "rounded-lg border border-line bg-bg-2 px-3 py-2 text-left transition-colors",
                  b.cat
                    ? "cursor-pointer hover:border-line-2 hover:bg-surface-2"
                    : "cursor-default",
                )}
              >
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="flex items-center gap-1.5 font-medium text-ink">
                    <Icon size={13} className={b.tone} /> {b.label}
                  </span>
                  <span className="font-mono font-bold text-ink tabular-nums">{val}</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      b.key === "hanging"
                        ? "bg-danger"
                        : b.key === "tactics"
                          ? "bg-warn"
                          : b.key === "opening"
                            ? "bg-info"
                            : b.key === "conversion"
                              ? "bg-brilliant"
                              : "bg-primary",
                    )}
                    style={{ width: `${(val / maxBucket) * 100}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
