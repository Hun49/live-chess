import { BarChart3, ChevronRight, Clock3, RefreshCw, ScanSearch, Swords, Trash2, WifiOff } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Spinner } from '@/components/common';
import { useAuth } from '@/context/AuthContext';
import { useGames } from '@/context/GamesContext';
import { useToast } from '@/context/ToastContext';
import type { GameListItem } from '@/lib/api';
import { cn, timeAgo } from '@/lib/utils';

type Filter = 'all' | 'training' | 'analysis';

function accuracyShort(g: GameListItem): string {
  const s = g.summary;
  if (!s?.accuracy) return '—';
  if (g.type === 'training' && g.userColor) {
    const mine = g.userColor === 'w' ? s.accuracy.w : s.accuracy.b;
    const theirs = g.userColor === 'w' ? s.accuracy.b : s.accuracy.w;
    return `${Math.round(mine)}% / ${Math.round(theirs)}%`;
  }
  return `${Math.round(s.accuracy.w)}% / ${Math.round(s.accuracy.b)}%`;
}

function resultTone(g: GameListItem): string {
  if (!g.result || g.result === '*' || g.result === '1/2-1/2') return 'text-muted';
  if (g.type === 'training' && g.userColor) {
    const userWon = (g.userColor === 'w' && g.result === '1-0') || (g.userColor === 'b' && g.result === '0-1');
    return userWon ? 'text-primary-2' : 'text-danger';
  }
  return 'text-ink';
}

export default function HistoryPage() {
  const { user, loading: authLoading, offline } = useAuth();
  const { games, loading, refresh, removeGame } = useGames();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filtered = useMemo(() => games.filter((g) => (filter === 'all' ? true : g.type === filter)), [games, filter]);
  const counts = useMemo(
    () => ({
      all: games.length,
      training: games.filter((g) => g.type === 'training').length,
      analysis: games.filter((g) => g.type === 'analysis').length,
    }),
    [games],
  );

  const onDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await removeGame(id);
      toast('Game deleted', 'success');
    } catch {
      toast('Could not delete that game', 'error');
    } finally {
      setDeletingId(null);
      setConfirmId(null);
    }
  };

  if (offline || (!user && !authLoading)) {
    return (
      <div className="mx-auto max-w-[1160px] px-4 pt-8 sm:px-6 lg:px-8">
        <div className="card mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-10 text-center">
          <WifiOff size={20} className="text-warn" />
          <div className="text-[14px] font-semibold text-ink">History is offline</div>
          <p className="text-[12px] text-muted">Start the local server (`npm start` or `npm run dev`) to access your saved library.</p>
          <button type="button" className="btn-soft mt-1 px-3 py-1.5 text-[12px]" onClick={() => void refresh()}>
            <RefreshCw size={13} /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1180px] px-4 pt-6 pb-8 sm:px-6 lg:px-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold tracking-[-0.025em] text-ink">Session ledger</h1>
          <p className="mt-1 text-[12.5px] text-muted">All training matches and analyzed games stored locally in SQLite.</p>
        </div>
        <button type="button" className="btn-soft px-3 py-1.5 text-[12px]" onClick={() => void refresh()} disabled={loading}>
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {/* Underline Filter Bar */}
      <div className="mb-4 flex items-center gap-5 border-b border-line">
        {(
          [
            ['all', `All (${counts.all})`],
            ['training', `Training (${counts.training})`],
            ['analysis', `Analysis (${counts.analysis})`],
          ] as Array<[Filter, string]>
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setFilter(val)}
            className={cn(
              'cursor-pointer border-b-2 pb-2.5 text-[12.5px] font-medium transition-colors',
              filter === val ? 'border-ink font-semibold text-ink' : 'border-transparent text-muted hover:text-ink',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {loading && games.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-16 text-[12px] text-faint">
          <Spinner size={16} /> Loading sessions…
        </div>
      ) : filtered.length === 0 ? (
        <div className="card flex flex-col items-center gap-2.5 px-6 py-14 text-center">
          <Clock3 size={20} className="text-faint" />
          <div className="text-[14px] font-semibold text-ink">{games.length === 0 ? 'No saved games yet' : 'Nothing under this filter'}</div>
          <p className="max-w-xs text-[12px] text-faint">Play a match or analyze a PGN and it will appear in this ledger automatically.</p>
          {games.length === 0 && (
            <div className="mt-2 flex gap-2">
              <button type="button" className="btn-primary px-3.5 py-2 text-[12px]" onClick={() => navigate('/train')}>
                <Swords size={14} /> Train
              </button>
              <button type="button" className="btn-soft px-3.5 py-2 text-[12px]" onClick={() => navigate('/analyze')}>
                <ScanSearch size={14} /> Analyze
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="hidden grid-cols-[minmax(0,1fr)_120px_76px_110px_96px_124px] items-center gap-3 border-b border-line bg-bg-2 px-4 py-2 text-[10.5px] font-semibold tracking-wider text-faint uppercase md:grid">
            <span>Session</span>
            <span>Mode</span>
            <span className="text-center">Result</span>
            <span className="text-center">Accuracy</span>
            <span className="text-right">Saved</span>
            <span />
          </div>
          <div className="divide-y divide-line">
            {filtered.map((g) => (
              <div
                key={g.id}
                className="flex flex-col gap-2 px-4 py-3 transition-colors hover:bg-surface-2/60 md:grid md:grid-cols-[minmax(0,1fr)_120px_76px_110px_96px_124px] md:items-center md:gap-3"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line bg-bg-2 text-muted">
                    {g.type === 'training' ? <Swords size={13} /> : <BarChart3 size={13} />}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold text-ink">{g.title}</div>
                    <div className="truncate text-[11px] text-faint">
                      {g.summary?.opening?.name ?? (g.userColor ? `Played ${g.userColor === 'w' ? 'White' : 'Black'}` : 'Game review')}
                    </div>
                  </div>
                </div>

                <div className="hidden text-[12px] text-muted md:block">{g.type === 'training' ? g.bandLabel || 'Training' : 'Analysis'}</div>
                <div className={cn('hidden text-center font-mono text-[12px] font-bold md:block', resultTone(g))}>{g.result && g.result !== '*' ? g.result : '—'}</div>
                <div className="hidden text-center font-mono text-[11.5px] text-muted tabular-nums md:block">{accuracyShort(g)}</div>
                <div className="hidden text-right text-[11px] text-faint tabular-nums md:block">{timeAgo(g.createdAt)}</div>

                <div className="flex items-center justify-end gap-1.5">
                  {confirmId === g.id ? (
                    <>
                      <button type="button" className="btn-danger px-2.5 py-1 text-[11px]" onClick={() => void onDelete(g.id)} disabled={deletingId === g.id}>
                        {deletingId === g.id ? <Spinner size={12} /> : 'Delete'}
                      </button>
                      <button type="button" className="btn-ghost px-2 py-1 text-[11px]" onClick={() => setConfirmId(null)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="icon-btn h-7 w-7" onClick={() => setConfirmId(g.id)} title="Delete" aria-label={`Delete ${g.title}`}>
                        <Trash2 size={13} />
                      </button>
                      <button type="button" className="btn-soft px-2.5 py-1 text-[11.5px]" onClick={() => navigate(`/analyze?game=${g.id}`)}>
                        {g.summary ? 'Review' : 'Open'} <ChevronRight size={13} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
