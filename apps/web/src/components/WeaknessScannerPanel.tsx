import { AlertTriangle, Pause, Play, RefreshCw, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ProgressBar, Spinner } from "@/components/common";
import { useEngine } from "@/context/EngineContext";
import { useToast } from "@/context/ToastContext";
import { api, type ChessComProfile, type WeaknessReport } from "@/lib/api";
import { runWeaknessScan } from "@/lib/weakness-scanner";
import { cn } from "@/lib/utils";

interface WeaknessScannerPanelProps {
  compact?: boolean;
  onReportChange: (report: WeaknessReport | null) => void;
  onDrillsUpdated: () => void;
}

const PRESETS = [10, 25, 50, 100] as const;

export function WeaknessScannerPanel({
  compact = false,
  onReportChange,
  onDrillsUpdated,
}: WeaknessScannerPanelProps) {
  const { engine, getAnalysisPool, cache, status: engineStatus } = useEngine();
  const { toast } = useToast();

  const [profiles, setProfiles] = useState<ChessComProfile[]>([]);
  const [username, setUsername] = useState("");
  const [scannedIds, setScannedIds] = useState<string[]>([]);
  const [report, setReport] = useState<WeaknessReport | null>(null);
  const [availableCount, setAvailableCount] = useState(0);
  const [scanLimit, setScanLimit] = useState(100);
  const [liveDone, setLiveDone] = useState(0);
  const [running, setRunning] = useState(false);
  const [currentTitle, setCurrentTitle] = useState("");
  const [addedCount, setAddedCount] = useState(0);
  const lastAddedRef = useRef(0);
  const stopRef = useRef(false);

  const pushReport = useCallback(
    (next: WeaknessReport | null) => {
      setReport(next);
      onReportChange(next);
    },
    [onReportChange],
  );

  const loadState = useCallback(
    async (u?: string) => {
      try {
        const pRes = await api.listChessComProfiles();
        setProfiles(pRes.profiles);
        const chosen =
          u || (pRes.profiles.find((p) => p.isMain) ?? pRes.profiles[0])?.username || "";
        setUsername(chosen);
        if (!chosen) return;
        const [scan, batch] = await Promise.all([
          api.getWeaknessScan(chosen),
          api.getGamesBatch(chosen, 100),
        ]);
        setScannedIds(scan.scannedIds);
        pushReport(scan.report);
        setAvailableCount(batch.games.length);
        const savedTarget = scan.targetCount || batch.games.length || 100;
        setScanLimit(Math.max(1, Math.min(batch.games.length || 100, savedTarget)));
      } catch {
        /* offline */
      }
    },
    [pushReport],
  );

  useEffect(() => {
    void loadState();
    return () => {
      stopRef.current = true;
    };
  }, [loadState]);

  const effectiveLimit = availableCount > 0 ? Math.min(scanLimit, availableCount) : scanLimit;

  const startScan = async (options?: { resetFirst?: boolean }) => {
    if (!username || !engine || engineStatus !== "ready") {
      toast("Engine or Chess.com profile not ready", "info");
      return;
    }
    stopRef.current = false;
    setRunning(true);
    setAddedCount(0);
    lastAddedRef.current = 0;
    setLiveDone(options?.resetFirst ? 0 : scannedIds.length);
    try {
      let baseScanned = scannedIds;
      let baseReport = report;
      if (options?.resetFirst) {
        await api.resetWeaknessScan(username).catch(() => undefined);
        baseScanned = [];
        baseReport = null;
        setScannedIds([]);
        pushReport(null);
      }

      const batch = await api.getGamesBatch(username, 100);
      setAvailableCount(batch.games.length);
      if (!batch.games.length) {
        toast("Sync Chess.com games first", "info");
        setRunning(false);
        return;
      }

      const targetGames = batch.games.slice(
        0,
        Math.max(1, Math.min(scanLimit, batch.games.length)),
      );
      const pool = await getAnalysisPool().catch(() => [engine]);
      const result = await runWeaknessScan({
        username,
        games: targetGames,
        targetCount: targetGames.length,
        scannedIds: baseScanned,
        initialReport: baseReport,
        engine,
        extraEngines: pool.slice(1),
        cache,
        shouldStop: () => stopRef.current,
        onUpdate: (u) => {
          setCurrentTitle(u.currentTitle);
          pushReport(u.report);
          setLiveDone(u.done);
          setAddedCount(u.addedDrills);
          if (u.addedDrills > lastAddedRef.current) {
            lastAddedRef.current = u.addedDrills;
            onDrillsUpdated();
          }
        },
      });
      setScannedIds(result.scannedIds);
      pushReport(result.report);
      onDrillsUpdated();
      if (!stopRef.current) {
        toast(
          `Scan complete (${result.report.gamesScanned} games) — ${result.addedDrills} new drills harvested!`,
          "success",
        );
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
    pushReport(null);
    setAddedCount(0);
    toast("Scan progress reset (existing drills kept)", "info");
  };

  if (profiles.length === 0) {
    return null;
  }

  const doneCount = Math.min(effectiveLimit, running ? liveDone : scannedIds.length);
  const pct = effectiveLimit ? (doneCount / effectiveLimit) * 100 : 0;
  const needsUpgradeRescan = Boolean(report && report.gamesScanned > 0 && !report.phaseStats);

  return (
    <div className={cn("card min-w-0", compact ? "mb-4 p-3.5" : "mb-4 p-4 sm:p-5")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <AlertTriangle size={14} className="shrink-0 text-warn" />
            <h2 className="text-[13.5px] font-bold text-ink">
              {compact ? "Player Scan" : "0–100 Game Player Scan"}
            </h2>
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
              ? `Scanning: ${currentTitle} (${doneCount}/${effectiveLimit} · +${addedCount} drills)`
              : report && report.gamesScanned > 0
                ? `${report.gamesScanned} games analyzed · ${report.avgAccuracy}% avg accuracy`
                : `Pick 1–${availableCount || 100} recent synced games to uncover opening, middlegame, endgame & conversion leaks.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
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
              {doneCount > 0 && doneCount < effectiveLimit
                ? `Resume (${doneCount}/${effectiveLimit})`
                : doneCount >= effectiveLimit && effectiveLimit > 0
                  ? "Scan new"
                  : `Scan ${effectiveLimit} games`}
            </button>
          )}
          {doneCount > 0 && !running && (
            <button
              type="button"
              className="icon-btn h-8 w-8"
              onClick={() => void resetScan()}
              title="Reset scan progress (keeps your drills)"
              aria-label="Reset scan progress"
            >
              <RotateCcw size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Scan count range selector (shown in full mode or while choosing) */}
      {!compact && availableCount > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <span className="text-[11px] font-semibold text-faint uppercase">Scope</span>
          <div className="flex flex-wrap gap-1">
            {PRESETS.filter((p) => p <= Math.max(availableCount, 10)).map((p) => {
              const capped = Math.min(p, availableCount);
              const active = effectiveLimit === capped;
              return (
                <button
                  key={p}
                  type="button"
                  disabled={running}
                  onClick={() => setScanLimit(capped)}
                  className={cn(
                    "cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium tabular-nums transition-colors disabled:opacity-50",
                    active
                      ? "border-ink bg-ink text-bg"
                      : "border-line bg-bg-2 text-muted hover:text-ink",
                  )}
                >
                  {capped}
                </button>
              );
            })}
          </div>
          <div className="flex min-w-[140px] flex-1 items-center gap-2">
            <input
              type="range"
              aria-label="Games to scan"
              min={1}
              max={availableCount}
              value={effectiveLimit}
              disabled={running}
              onChange={(e) => setScanLimit(Number(e.target.value))}
              className="h-1.5 w-full cursor-pointer accent-emerald-600 disabled:opacity-50"
            />
            <span className="shrink-0 font-mono text-[11px] font-semibold text-ink tabular-nums">
              {effectiveLimit}/{availableCount}
            </span>
          </div>
        </div>
      )}

      {(running || doneCount > 0) && (
        <div className="mt-3">
          <ProgressBar value={pct} />
        </div>
      )}

      {!running && needsUpgradeRescan && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-bg-2 px-3 py-2 text-[11.5px]">
          <span className="text-muted">
            Re-scan once to unlock Opening / Middlegame / Endgame accuracy & blown-win conversion
            stats. Existing drill mastery is kept.
          </span>
          <button
            type="button"
            className="btn-soft shrink-0 px-2.5 py-1 text-[11px]"
            disabled={engineStatus !== "ready"}
            onClick={() => void startScan({ resetFirst: true })}
          >
            <RefreshCw size={12} /> Re-scan with insights
          </button>
        </div>
      )}
    </div>
  );
}
