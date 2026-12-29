import { ArrowUpDown, CheckCircle2, Clock, Flame, Lightbulb, Play, Radar, RotateCcw, ScanSearch, SkipForward, Trash2, Zap } from 'lucide-react';
import { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Board } from '@/components/Board';
import { CoachAvatar, type CoachMood } from '@/components/CoachAvatar';
import { ProgressBar, Spinner } from '@/components/common';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { computeThreatRadar, legalDests } from '@/engine/chess-utils';
import { api, type BlunderDrillItem } from '@/lib/api';
import { playSound } from '@/lib/sounds';
import { cn } from '@/lib/utils';

type DrillFilter = 'due' | 'all' | 'blunder' | 'miss' | 'mastered';

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function DrillsPage() {
  const { user, offline } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [drills, setDrills] = useState<BlunderDrillItem[]>([]);
  const [stats, setStats] = useState<{ total: number; due: number; mastered: number; accuracy: number | null }>({
    total: 0,
    due: 0,
    mastered: 0,
    accuracy: null,
  });
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<DrillFilter>('due');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [status, setStatus] = useState<'solving' | 'wrong' | 'solved' | 'revealed'>('solving');
  const [lastWrongSan, setLastWrongSan] = useState<string | null>(null);
  const [hintStep, setHintStep] = useState<0 | 1 | 2>(0);
  const [failedThisTry, setFailedThisTry] = useState(false);
  const [showRadar, setShowRadar] = useState(false);
  const [orientationOverride, setOrientationOverride] = useState<'white' | 'black' | null>(null);
  const [fxSquare, setFxSquare] = useState<{ square: string; kind: 'brilliant' | 'error'; nonce: number } | null>(null);
  const [pendingPromo, setPendingPromo] = useState<{ from: string; to: string } | null>(null);

  // Woodpecker timed sprint state
  const [sprint, setSprint] = useState<{ queue: string[]; idx: number; solvedClean: number; startedAt: number; elapsedSec: number; done: boolean } | null>(null);
  const errTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadDrills = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.listDrills();
      setDrills(res.drills);
      setStats(res.stats);
      setFilter((prev) => (prev === 'due' && res.stats.due === 0 && res.stats.total > 0 ? 'all' : prev));
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadDrills();
  }, [loadDrills]);

  useEffect(() => {
    if (!sprint || sprint.done) return;
    const id = setInterval(() => {
      setSprint((prev) => (prev && !prev.done ? { ...prev, elapsedSec: Math.floor((Date.now() - prev.startedAt) / 1000) } : prev));
    }, 1000);
    return () => clearInterval(id);
  }, [sprint?.done, sprint?.startedAt]);

  useEffect(() => {
    return () => {
      if (errTimerRef.current) clearTimeout(errTimerRef.current);
    };
  }, []);

  const filtered = useMemo(() => {
    const now = Date.now();
    return drills.filter((d) => {
      if (filter === 'due') return !d.mastered && d.nextDueAt <= now;
      if (filter === 'mastered') return d.mastered;
      if (filter === 'blunder') return d.classification === 'blunder';
      if (filter === 'miss') return d.classification === 'miss';
      return true;
    });
  }, [drills, filter]);

  const activeDrill = useMemo(() => {
    if (sprint && !sprint.done) {
      return drills.find((d) => d.id === sprint.queue[sprint.idx]) ?? null;
    }
    if (activeId) return drills.find((d) => d.id === activeId) ?? null;
    return filtered[0] ?? null;
  }, [sprint, drills, activeId, filtered]);

  const resetTurn = useCallback(() => {
    setStatus('solving');
    setLastWrongSan(null);
    setHintStep(0);
    setFailedThisTry(false);
    setOrientationOverride(null);
    setFxSquare(null);
    setPendingPromo(null);
  }, []);

  const selectDrill = useCallback(
    (id: string) => {
      setSprint(null);
      setActiveId(id);
      resetTurn();
    },
    [resetTurn],
  );

  const startWoodpecker = () => {
    const pool = filtered.length ? filtered : drills.filter((d) => !d.mastered);
    if (!pool.length) {
      toast('No drills queued yet — analyze a game first', 'info');
      return;
    }
    const queue = pool.slice(0, 20).map((d) => d.id);
    setSprint({ queue, idx: 0, solvedClean: 0, startedAt: Date.now(), elapsedSec: 0, done: false });
    setActiveId(queue[0]);
    resetTurn();
  };

  const advance = useCallback(() => {
    if (sprint && !sprint.done) {
      const nextIdx = sprint.idx + 1;
      if (nextIdx >= sprint.queue.length) {
        setSprint({ ...sprint, done: true });
        return;
      }
      setSprint({ ...sprint, idx: nextIdx });
      setActiveId(sprint.queue[nextIdx]);
      resetTurn();
      return;
    }
    if (!activeDrill || filtered.length <= 1) {
      resetTurn();
      return;
    }
    const curIdx = filtered.findIndex((d) => d.id === activeDrill.id);
    const next = filtered[(curIdx + 1) % filtered.length];
    if (next) {
      setActiveId(next.id);
      resetTurn();
    }
  }, [sprint, activeDrill, filtered, resetTurn]);

  const recordAttempt = useCallback(async (drillId: string, correct: boolean) => {
    try {
      const { drill: updated } = await api.recordDrillAttempt(drillId, correct);
      setDrills((prev) => {
        const next = prev.map((d) => (d.id === updated.id ? updated : d));
        const now = Date.now();
        const due = next.filter((d) => !d.mastered && d.nextDueAt <= now).length;
        const mastered = next.filter((d) => d.mastered).length;
        const att = next.reduce((a, d) => a + d.attempts, 0);
        const cor = next.reduce((a, d) => a + d.correct, 0);
        setStats({ total: next.length, due, mastered, accuracy: att ? Math.round((cor / att) * 100) : null });
        return next;
      });
    } catch {
      /* ignore */
    }
  }, []);

  const attemptMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      if (!activeDrill || status === 'solved' || status === 'revealed') return;
      try {
        const ch = new Chess(activeDrill.fenBefore);
        const mv = ch.move({ from, to, promotion });
        if (!mv) return;
        const playedBase = `${from}${to}`;
        const bestBase = activeDrill.bestUci.slice(0, 4);
        // Pin activeId so solving the last Due drill keeps its celebration & "Next drill" visible
        if (!activeId) setActiveId(activeDrill.id);
        if (playedBase === bestBase || mv.san === activeDrill.bestSan) {
          playSound('brilliant', { gain: 0.85 });
          setStatus('solved');
          setFxSquare({ square: mv.to, kind: 'brilliant', nonce: Date.now() });
          const clean = !failedThisTry && hintStep === 0;
          if (clean && sprint && !sprint.done) {
            setSprint((s) => (s ? { ...s, solvedClean: s.solvedClean + 1 } : s));
          }
          void recordAttempt(activeDrill.id, clean);
        } else {
          playSound('illegal');
          setStatus('wrong');
          setLastWrongSan(mv.san);
          setFailedThisTry(true);
          setFxSquare({ square: mv.to, kind: 'error', nonce: Date.now() });
          if (errTimerRef.current) clearTimeout(errTimerRef.current);
          errTimerRef.current = setTimeout(() => setFxSquare(null), 650);
          void recordAttempt(activeDrill.id, false);
        }
      } catch {
        playSound('illegal');
      }
    },
    [activeDrill, activeId, status, failedThisTry, hintStep, sprint, recordAttempt],
  );

  const onMove = useCallback(
    (from: string, to: string) => {
      if (!activeDrill || status === 'solved' || status === 'revealed') return;
      const ch = new Chess(activeDrill.fenBefore);
      const legal = ch.moves({ square: from as any, verbose: true }).filter((m) => m.to === to);
      if (!legal.length) return;
      if (legal.some((m) => m.promotion)) {
        setPendingPromo({ from, to });
        return;
      }
      attemptMove(from, to);
    },
    [activeDrill, status, attemptMove],
  );

  const getDests = useCallback(
    (from: string) => {
      if (!activeDrill || status === 'solved' || status === 'revealed') return [];
      try {
        return legalDests(new Chess(activeDrill.fenBefore), from);
      } catch {
        return [];
      }
    },
    [activeDrill, status],
  );

  const removeActive = async () => {
    if (!activeDrill) return;
    try {
      await api.deleteDrill(activeDrill.id);
      setDrills((prev) => {
        const next = prev.filter((d) => d.id !== activeDrill.id);
        const now = Date.now();
        setStats((s) => ({
          ...s,
          total: next.length,
          due: next.filter((d) => !d.mastered && d.nextDueAt <= now).length,
          mastered: next.filter((d) => d.mastered).length,
        }));
        return next;
      });
      setActiveId(null);
      resetTurn();
      toast('Drill removed', 'info');
    } catch {
      toast('Could not remove drill', 'error');
    }
  };

  const radarHighlights = useMemo(() => {
    if (!showRadar || !activeDrill) return [];
    return computeThreatRadar(activeDrill.fenBefore);
  }, [showRadar, activeDrill]);

  const boardHighlights = useMemo(() => {
    const list: Array<{ square: string; kind: 'hint' | 'error' | 'selected' | 'hanging' | 'threat' }> = [...radarHighlights];
    if (activeDrill && hintStep >= 1 && status !== 'solved' && status !== 'revealed') {
      list.push({ square: activeDrill.bestUci.slice(0, 2), kind: 'hint' });
    }
    return list;
  }, [radarHighlights, activeDrill, hintStep, status]);

  const arrows = useMemo(() => {
    if (!activeDrill) return [];
    if (status === 'solved' || status === 'revealed' || hintStep === 2) {
      return [{ from: activeDrill.bestUci.slice(0, 2), to: activeDrill.bestUci.slice(2, 4), color: '#059669' }];
    }
    return [];
  }, [activeDrill, status, hintStep]);

  const orientation = orientationOverride ?? (activeDrill?.color === 'b' ? 'black' : 'white');
  const coachMood: CoachMood =
    status === 'solved' ? 'pass' : status === 'wrong' ? 'mistake' : status === 'revealed' ? 'warning' : 'thinking';
  const coachMessage = !activeDrill
    ? 'Every blunder (≥15% win loss) and missed win from your games lands here automatically. Hit Woodpecker Run to drill them fast.'
    : status === 'solved'
      ? `Clean find! ${activeDrill.bestSan} beats ${activeDrill.playedSan} (saved ${Math.round(activeDrill.winLoss)}% win chance).`
      : status === 'revealed'
        ? `Solution: ${activeDrill.bestSan}. In the game you played ${activeDrill.playedSan} (-${Math.round(activeDrill.winLoss)}%).`
        : status === 'wrong'
          ? `Not ${lastWrongSan} — look for a forcing capture, check, or threat against ${activeDrill.playedSan}.`
          : `You played ${activeDrill.playedSan} (${activeDrill.classification}, -${Math.round(activeDrill.winLoss)}%). Find the stronger move for ${activeDrill.color === 'w' ? 'White' : 'Black'}!`;

  if (offline || !user) {
    return (
      <div className="page">
        <div className="card mx-auto max-w-md px-6 py-10 text-center">
          <div className="text-sm font-semibold text-ink">Blunder Gym needs the local server</div>
          <p className="mt-1 text-xs text-muted">Start Live Chess (`npm start`) so your harvested blunder drills sync from SQLite.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="mx-auto max-w-6xl">
        {/* Header + KPI strip */}
        <div className="card mb-4 p-5">
          <h1 className="sr-only">Personal Blunder Gym</h1>
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <CoachAvatar flat mood={coachMood} message={coachMessage} sublabel="Blunder Gym · Woodpecker Coach" className="max-w-2xl flex-1" />
            <div className="grid shrink-0 grid-cols-4 gap-2">
              <div className="card-2 px-3 py-2 text-center">
                <div className="text-[9.5px] font-bold tracking-wider text-faint uppercase">Total</div>
                <div className="text-lg font-extrabold text-ink tabular-nums">{stats.total}</div>
              </div>
              <div className="card-2 px-3 py-2 text-center">
                <div className="text-[9.5px] font-bold tracking-wider text-faint uppercase">Due</div>
                <div className="text-lg font-extrabold text-warn tabular-nums">{stats.due}</div>
              </div>
              <div className="card-2 px-3 py-2 text-center">
                <div className="text-[9.5px] font-bold tracking-wider text-faint uppercase">Mastered</div>
                <div className="text-lg font-extrabold text-primary-2 tabular-nums">{stats.mastered}</div>
              </div>
              <div className="card-2 px-3 py-2 text-center">
                <div className="text-[9.5px] font-bold tracking-wider text-faint uppercase">Acc</div>
                <div className="text-lg font-extrabold text-ink tabular-nums">{stats.accuracy !== null ? `${stats.accuracy}%` : '—'}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Filter bar + Woodpecker trigger */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['due', `Due (${stats.due})`],
                ['all', `All (${stats.total})`],
                ['blunder', 'Blunders'],
                ['miss', 'Misses'],
                ['mastered', 'Mastered'],
              ] as Array<[DrillFilter, string]>
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setSprint(null);
                  setFilter(val);
                  setActiveId(null);
                  resetTurn();
                }}
                className={cn(
                  'cursor-pointer rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors',
                  filter === val && !sprint ? 'border-ink bg-ink font-semibold text-bg' : 'border-line bg-surface text-muted hover:bg-surface-2 hover:text-ink',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            {sprint && !sprint.done && (
              <span className="chip border-primary/30 bg-primary/10 font-mono text-primary-2 tabular-nums">
                <Clock size={12} /> {formatTimer(sprint.elapsedSec)} · {sprint.idx + 1}/{sprint.queue.length}
              </span>
            )}
            <button type="button" className="btn-primary px-3.5 py-1.5 text-[12px]" onClick={startWoodpecker} disabled={drills.length === 0}>
              <Zap size={13} /> Woodpecker Run
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-xs text-faint">
            <Spinner size={15} /> Loading drills…
          </div>
        ) : sprint?.done ? (
          <div className="card mx-auto max-w-md p-8 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <Flame size={24} />
            </div>
            <h2 className="text-xl font-extrabold text-ink">Woodpecker Cycle Complete</h2>
            <p className="mt-1.5 text-xs text-muted">
              {sprint.solvedClean}/{sprint.queue.length} solved cleanly on the first try in <strong className="font-mono text-ink">{formatTimer(sprint.elapsedSec)}</strong>.
            </p>
            <div className="mt-5 flex justify-center gap-2">
              <button type="button" className="btn-primary px-4 py-2 text-xs" onClick={startWoodpecker}>
                <RotateCcw size={13} /> Run again faster
              </button>
              <button type="button" className="btn-soft px-4 py-2 text-xs" onClick={() => setSprint(null)}>
                Back to drills
              </button>
            </div>
          </div>
        ) : drills.length === 0 ? (
          <div className="card flex flex-col items-center gap-2.5 px-6 py-16 text-center">
            <CheckCircle2 size={24} className="text-primary" />
            <div className="text-[15px] font-bold text-ink">Your Blunder Gym is ready</div>
            <p className="max-w-md text-xs leading-relaxed text-muted">
              Analyze a Chess.com game or finish a training match against Stockfish. Every blunder (≥15% win loss) and missed win is automatically harvested into spaced-repetition drills here.
            </p>
            <div className="mt-2 flex gap-2">
              <button type="button" className="btn-primary px-4 py-2 text-xs" onClick={() => navigate('/analyze')}>
                <ScanSearch size={14} /> Analyze a game
              </button>
              <button type="button" className="btn-soft px-4 py-2 text-xs" onClick={() => navigate('/train')}>
                <Play size={13} fill="currentColor" /> Train vs SF 19
              </button>
            </div>
          </div>
        ) : !activeDrill ? (
          <div className="card px-6 py-12 text-center text-xs text-muted">
            No drills match this filter. Try switching to “All”.
          </div>
        ) : (
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
            {/* Board column */}
            <div className="mx-auto w-full max-w-[660px] xl:max-w-[min(640px,calc(100dvh-280px))]">
              <Board
                fen={activeDrill.fenBefore}
                orientation={orientation}
                highlights={boardHighlights}
                arrows={arrows}
                fxSquare={fxSquare}
                movable={status === 'solved' || status === 'revealed' ? 'none' : activeDrill.color}
                onMove={onMove}
                getDests={getDests}
                coords
              />
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    className="btn-soft px-3 py-1.5 text-xs"
                    disabled={status === 'solved' || status === 'revealed'}
                    onClick={() => setHintStep((h) => (h === 0 ? 1 : 2))}
                  >
                    <Lightbulb size={13} className="text-brilliant" /> {hintStep === 0 ? 'Hint (piece)' : hintStep === 1 ? 'Hint (arrow)' : 'Hint shown'}
                  </button>
                  <button
                    type="button"
                    className="btn-soft px-3 py-1.5 text-xs"
                    disabled={status === 'solved' || status === 'revealed'}
                    onClick={() => {
                      if (!activeId) setActiveId(activeDrill.id);
                      setStatus('revealed');
                      setFailedThisTry(true);
                      void recordAttempt(activeDrill.id, false);
                    }}
                  >
                    Show answer
                  </button>
                  <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={advance}>
                    <SkipForward size={13} /> {status === 'solved' || status === 'revealed' ? 'Next drill' : 'Skip'}
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className={cn('icon-btn', showRadar && 'border-warn/50 bg-warn/10 text-warn')}
                    onClick={() => setShowRadar((v) => !v)}
                    aria-label="Toggle hanging piece radar"
                    title="Hanging-piece & threat radar"
                  >
                    <Radar size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setOrientationOverride(orientation === 'white' ? 'black' : 'white')}
                    aria-label="Flip board"
                    title="Flip board"
                  >
                    <ArrowUpDown size={15} />
                  </button>
                </div>
              </div>
            </div>

            {/* Drill sidebar */}
            <div className="flex flex-col gap-3">
              <div className="card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          'chip px-2 py-0.5 text-[10px] font-bold uppercase',
                          activeDrill.classification === 'blunder'
                            ? 'border-danger/30 bg-danger/10 text-danger'
                            : 'border-warn/30 bg-warn/10 text-warn',
                        )}
                      >
                        {activeDrill.classification}
                      </span>
                      <span className="chip px-2 py-0.5 text-[10px] tabular-nums">-{Math.round(activeDrill.winLoss)}%</span>
                      {activeDrill.mastered ? (
                        <span className="chip border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] text-primary">Mastered</span>
                      ) : (
                        <span className="chip px-2 py-0.5 text-[10px]">Streak {activeDrill.streak}/3</span>
                      )}
                    </div>
                    <div className="mt-2 truncate text-[13.5px] font-bold text-ink">{activeDrill.title}</div>
                    <div className="mt-0.5 text-[11px] text-faint">
                      Move {Math.ceil(activeDrill.ply / 2)} · {activeDrill.color === 'w' ? 'White' : 'Black'} to move
                      {activeDrill.openingName ? ` · ${activeDrill.openingName}` : ''}
                    </div>
                  </div>
                  <button type="button" className="icon-btn h-7 w-7" onClick={() => void removeActive()} title="Delete drill" aria-label="Delete drill">
                    <Trash2 size={13} />
                  </button>
                </div>

                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-[10.5px] text-faint">
                    <span>Mastery streak</span>
                    <span className="tabular-nums">{activeDrill.streak}/3 clean</span>
                  </div>
                  <ProgressBar value={(Math.min(3, activeDrill.streak) / 3) * 100} />
                </div>

                {activeDrill.gameId && (
                  <button
                    type="button"
                    className="btn-soft mt-3 w-full px-3 py-1.5 text-xs"
                    onClick={() => navigate(`/analyze?game=${activeDrill.gameId}&ply=${activeDrill.ply}`)}
                  >
                    <ScanSearch size={13} /> Open full game in Analyze
                  </button>
                )}
              </div>

              <div className="card overflow-hidden">
                <div className="border-b border-line px-4 py-2.5 text-[12px] font-semibold text-ink">
                  Queue ({filtered.length})
                </div>
                <div className="max-h-[340px] divide-y divide-line overflow-y-auto">
                  {filtered.slice(0, 60).map((d) => {
                    const active = activeDrill.id === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => selectDrill(d.id)}
                        className={cn(
                          'flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors',
                          active ? 'bg-surface-2' : 'hover:bg-surface-2/60',
                        )}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[12.5px] font-semibold text-ink">
                            {Math.ceil(d.ply / 2)}. {d.playedSan}
                            <span className="ml-1.5 text-[11px] font-normal text-faint">· {d.title}</span>
                          </div>
                          <div className="text-[10.5px] text-faint">
                            -{Math.round(d.winLoss)}% · {d.mastered ? 'Mastered' : `Streak ${d.streak}/3`}
                          </div>
                        </div>
                        <span
                          className={cn(
                            'h-2 w-2 shrink-0 rounded-full',
                            d.mastered ? 'bg-primary' : d.classification === 'blunder' ? 'bg-danger' : 'bg-warn',
                          )}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {pendingPromo && activeDrill && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
            <div className="card w-full max-w-xs p-5 text-center">
              <div className="text-sm font-bold text-ink">Promote to</div>
              <div className="mt-3 grid grid-cols-4 gap-2">
                {(['q', 'r', 'b', 'n'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    className="flex cursor-pointer items-center justify-center rounded-xl border border-line bg-surface-2 p-2 hover:border-primary/60"
                    onClick={() => {
                      attemptMove(pendingPromo.from, pendingPromo.to, p);
                      setPendingPromo(null);
                    }}
                  >
                    <img src={`/pieces/${activeDrill.color}${p.toUpperCase()}.svg`} alt={p} className="h-12 w-12" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
