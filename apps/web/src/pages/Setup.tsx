import { Chess } from "chess.js";
import {
  ArrowUpDown,
  Check,
  Copy,
  Eraser,
  LayoutGrid,
  MousePointerClick,
  Play,
  RotateCcw,
  ScanSearch,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Board, fenToPieces } from "@/components/Board";
import { Segmented } from "@/components/common";
import { useToast } from "@/context/ToastContext";
import { soundForMove } from "@/engine/chess-utils";
import { playSound } from "@/lib/sounds";
import { clamp, cn } from "@/lib/utils";

const FILES = "abcdefgh";
const PIECE_TYPES = [
  { code: "K", name: "King", key: "k" },
  { code: "Q", name: "Queen", key: "q" },
  { code: "R", name: "Rook", key: "r" },
  { code: "B", name: "Bishop", key: "b" },
  { code: "N", name: "Knight", key: "n" },
  { code: "P", name: "Pawn", key: "p" },
] as const;
const WHITE_PALETTE = ["wK", "wQ", "wR", "wB", "wN", "wP"];
const BLACK_PALETTE = ["bK", "bQ", "bR", "bB", "bN", "bP"];
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function piecesToBoardFen(pieces: Record<string, string>): string {
  const rows: string[] = [];
  for (let rank = 8; rank >= 1; rank--) {
    let row = "";
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = pieces[`${FILES[f]}${rank}`];
      if (!p) {
        empty++;
        continue;
      }
      if (empty) {
        row += empty;
        empty = 0;
      }
      row += p[0] === "w" ? p[1] : p[1].toLowerCase();
    }
    if (empty) row += empty;
    rows.push(row);
  }
  return rows.join("/");
}

interface CastlingRights {
  K: boolean;
  Q: boolean;
  k: boolean;
  q: boolean;
}

function eligibleCastling(pieces: Record<string, string>): CastlingRights {
  return {
    K: pieces.e1 === "wK" && pieces.h1 === "wR",
    Q: pieces.e1 === "wK" && pieces.a1 === "wR",
    k: pieces.e8 === "bK" && pieces.h8 === "bR",
    q: pieces.e8 === "bK" && pieces.a8 === "bR",
  };
}

function castleString(rights: CastlingRights): string {
  return (["K", "Q", "k", "q"] as const).filter((c) => rights[c]).join("") || "-";
}

function validatePosition(pieces: Record<string, string>, turn: "w" | "b", rights: CastlingRights) {
  const errors: string[] = [];
  const counts: Record<string, number> = {};
  let backRankPawn = false;
  for (const [sq, p] of Object.entries(pieces)) {
    counts[p] = (counts[p] ?? 0) + 1;
    if (p[1] === "P" && (sq[1] === "1" || sq[1] === "8")) backRankPawn = true;
  }
  if ((counts.wK ?? 0) === 0) errors.push("White needs a king.");
  if ((counts.wK ?? 0) > 1) errors.push("White can only have one king.");
  if ((counts.bK ?? 0) === 0) errors.push("Black needs a king.");
  if ((counts.bK ?? 0) > 1) errors.push("Black can only have one king.");
  if (backRankPawn) errors.push("Pawns cannot stand on the 1st or 8th rank.");
  if ((counts.wP ?? 0) > 8) errors.push("White can have at most 8 pawns.");
  if ((counts.bP ?? 0) > 8) errors.push("Black can have at most 8 pawns.");

  const board = piecesToBoardFen(pieces);
  const castleStr = castleString(rights);
  let fen: string | null = null;
  let inCheck = false;

  if (!errors.length) {
    const otherTurn: "w" | "b" = turn === "w" ? "b" : "w";
    try {
      const test = new Chess(`${board} ${otherTurn} ${castleStr} - 0 1`);
      if (test.inCheck()) {
        errors.push(
          `${otherTurn === "w" ? "White" : "Black"} is in check, but it is ${turn === "w" ? "White" : "Black"}'s turn.`,
        );
      }
    } catch {
      errors.push("This position is not legal.");
    }
  }

  if (!errors.length) {
    try {
      const candidate = new Chess(`${board} ${turn} ${castleStr} - 0 1`);
      inCheck = candidate.inCheck();
      if (candidate.isCheckmate())
        errors.push(
          `${turn === "w" ? "White" : "Black"} is already checkmated — no moves to play.`,
        );
      else if (candidate.isStalemate())
        errors.push(`${turn === "w" ? "White" : "Black"} is stalemated — no legal moves.`);
      else if (candidate.moves().length === 0) errors.push("The side to move has no legal moves.");
      else fen = candidate.fen();
    } catch {
      errors.push("This position is not legal.");
    }
  }

  return { fen, errors, board, castleStr, inCheck };
}

export default function SetupPage() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [pieces, setPieces] = useState<Record<string, string>>(() => fenToPieces(START_FEN));
  const [turn, setTurn] = useState<"w" | "b">("w");
  const [rights, setRights] = useState<CastlingRights>({ K: true, Q: true, k: true, q: true });
  const [brush, setBrush] = useState<string | null>(null);
  const [orientation, setOrientation] = useState<"white" | "black">("white");
  const [popover, setPopover] = useState<{ sq: string; color: "w" | "b" } | null>(null);
  const [lastColor, setLastColor] = useState<"w" | "b">("w");
  const [lastDragMove, setLastDragMove] = useState<{ from: string; to: string } | null>(null);
  const boardContainerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const eligible = useMemo(() => eligibleCastling(pieces), [pieces]);
  const effectiveRights: CastlingRights = useMemo(
    () => ({
      K: rights.K && eligible.K,
      Q: rights.Q && eligible.Q,
      k: rights.k && eligible.k,
      q: rights.q && eligible.q,
    }),
    [rights, eligible],
  );

  const validation = useMemo(
    () => validatePosition(pieces, turn, effectiveRights),
    [pieces, turn, effectiveRights],
  );
  const boardFen = `${validation.board} ${turn} ${validation.castleStr}`;

  const placeFromPopover = useCallback((sq: string, pieceCode: string) => {
    setPieces((prev) => ({ ...prev, [sq]: pieceCode }));
    setLastColor(pieceCode[0] === "b" ? "b" : "w");
    setLastDragMove(null);
    setPopover(null);
  }, []);

  const onSquareErase = useCallback((sq: string) => {
    setPopover((prev) => (prev?.sq === sq ? null : prev));
    setPieces((prev) => {
      if (!prev[sq]) return prev;
      const next = { ...prev };
      delete next[sq];
      return next;
    });
    setLastDragMove(null);
  }, []);

  // Keyboard shortcuts while the square popover is open (W/B switch, K/Q/R/B/N/P place, Del remove, Esc close)
  useEffect(() => {
    if (!popover) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPopover(null);
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "w" || k === "b") {
        if (k === "b" && e.shiftKey) return;
        setPopover((prev) => (prev ? { ...prev, color: k } : null));
        setLastColor(k);
        return;
      }
      if (k === "backspace" || k === "delete") {
        onSquareErase(popover.sq);
        return;
      }
      const hit = PIECE_TYPES.find((pt) => pt.key === k);
      if (hit && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        placeFromPopover(popover.sq, `${popover.color}${hit.code}`);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (popoverRef.current?.contains(target)) return;
      if (boardContainerRef.current?.contains(target)) return;
      setPopover(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [popover, placeFromPopover, onSquareErase]);

  useEffect(() => {
    setPopover(null);
  }, [orientation]);

  // Strict legal moves for dragging any piece in Setup mode (evaluates for that piece's own color)
  const getSetupDests = useCallback(
    (from: string): string[] => {
      const piece = pieces[from];
      if (!piece) return [];
      const pieceColor: "w" | "b" = piece[0] === "b" ? "b" : "w";
      const tryFen = `${validation.board} ${pieceColor} ${validation.castleStr} - 0 1`;
      try {
        const ch = new Chess(tryFen);
        return [...new Set(ch.moves({ square: from as any, verbose: true }).map((m) => m.to))];
      } catch {
        return [];
      }
    },
    [pieces, validation.board, validation.castleStr],
  );

  const onLegalDragMove = useCallback(
    (from: string, to: string) => {
      const piece = pieces[from];
      if (!piece) return;
      const pieceColor: "w" | "b" = piece[0] === "b" ? "b" : "w";
      try {
        const ch = new Chess(`${validation.board} ${pieceColor} ${validation.castleStr} - 0 1`);
        const mv = ch.move({ from, to, promotion: "q" });
        if (!mv) {
          playSound("illegal");
          return;
        }
        setPopover(null);
        setPieces(fenToPieces(ch.fen()));
        setLastDragMove({ from: mv.from, to: mv.to });
        playSound(soundForMove(mv, ch));
      } catch {
        playSound("illegal");
      }
    },
    [pieces, validation.board, validation.castleStr],
  );

  const onIllegalDrop = useCallback(() => {
    playSound("illegal");
    const hasBothKings =
      Object.values(pieces).includes("wK") && Object.values(pieces).includes("bK");
    if (!hasBothKings) {
      toast("Add both kings first to drag legal moves", "info");
    }
  }, [pieces, toast]);

  const onSquareClick = (sq: string) => {
    if (brush === "erase") {
      onSquareErase(sq);
      return;
    }
    if (brush) {
      setPopover(null);
      setLastDragMove(null);
      setPieces((prev) => {
        const next = { ...prev };
        if (prev[sq] === brush) delete next[sq];
        else next[sq] = brush;
        return next;
      });
      return;
    }
    // Click any square -> open spawning popover
    setPopover((prev) => {
      if (prev?.sq === sq) return null;
      const existing = pieces[sq];
      const color: "w" | "b" = existing ? (existing[0] === "b" ? "b" : "w") : lastColor;
      return { sq, color };
    });
  };

  const popoverStyle = useMemo(() => {
    if (!popover) return null;
    const boardW = boardContainerRef.current?.clientWidth || 440;
    const popW = Math.min(312, Math.max(230, boardW - 16));
    const file = FILES.indexOf(popover.sq[0]);
    const rank = Number(popover.sq[1]);
    const col = orientation === "white" ? file : 7 - file;
    const row = orientation === "white" ? 8 - rank : rank - 1;
    const sqSize = boardW / 8;
    const centerX = (col + 0.5) * sqSize;
    const left = clamp(centerX - popW / 2, 8, Math.max(8, boardW - popW - 8));
    const openBelow = row <= 3;
    return {
      left: `${left}px`,
      width: `${popW}px`,
      ...(openBelow
        ? { top: `${((row + 1) / 8) * 100}%`, marginTop: "6px" }
        : { bottom: `${((8 - row) / 8) * 100}%`, marginBottom: "6px" }),
    };
  }, [popover, orientation]);

  const loadStart = () => {
    setPieces(fenToPieces(START_FEN));
    setTurn("w");
    setRights({ K: true, Q: true, k: true, q: true });
    setPopover(null);
    setLastDragMove(null);
  };

  const copyFen = () => {
    const fen = validation.fen ?? boardFen;
    void navigator.clipboard?.writeText(fen).then(
      () => toast("FEN copied", "success"),
      () => toast("Clipboard unavailable", "error"),
    );
  };

  const pieceCount = Object.keys(pieces).length;

  return (
    <div className="page">
      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* ---------- Board column ---------- */}
        <div className="mx-auto w-full min-w-0 max-w-[660px]">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[18px] font-bold tracking-[-0.02em] text-ink">Board editor</h2>
              <p className="text-[12px] text-muted">
                Drag any piece along its legal moves, or click a square to place or edit.
              </p>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setOrientation((o) => (o === "white" ? "black" : "white"))}
              title="Flip board"
              aria-label="Flip board"
            >
              <ArrowUpDown size={15} />
            </button>
          </div>

          <div ref={boardContainerRef} className="relative">
            <Board
              fen={boardFen}
              orientation={orientation}
              lastMove={lastDragMove}
              movable={brush === null ? "both" : "none"}
              onMove={brush === null ? onLegalDragMove : undefined}
              onIllegalDrop={brush === null ? onIllegalDrop : undefined}
              getDests={brush === null ? getSetupDests : undefined}
              onSquareClick={onSquareClick}
              onSquareErase={onSquareErase}
              selectedSquare={popover?.sq ?? null}
              coords
            />

            {popover && popoverStyle && (
              <div
                ref={popoverRef}
                role="dialog"
                aria-label={`Place piece on ${popover.sq}`}
                style={popoverStyle}
                className="animate-pop absolute z-50 rounded-xl border border-line-2 bg-surface p-2.5 shadow-[0_16px_40px_-8px_rgba(0,0,0,0.22)] dark:shadow-[0_20px_48px_-8px_rgba(0,0,0,0.65)]"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Top bar: White / Black boxes + square chip + close */}
                <div className="mb-2 flex items-center gap-1.5">
                  <div className="grid flex-1 grid-cols-2 gap-1">
                    {(["w", "b"] as const).map((c) => {
                      const active = popover.color === c;
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => {
                            setPopover((prev) => (prev ? { ...prev, color: c } : null));
                            setLastColor(c);
                          }}
                          className={cn(
                            "flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[12px] font-semibold transition-colors",
                            active
                              ? "border-ink bg-ink text-bg"
                              : "border-line bg-surface-2 text-muted hover:text-ink",
                          )}
                        >
                          <span
                            className={cn(
                              "h-2.5 w-2.5 rounded-full border",
                              c === "w"
                                ? "border-zinc-400 bg-white"
                                : "border-zinc-600 bg-zinc-900",
                            )}
                          />
                          {c === "w" ? "White" : "Black"}
                        </button>
                      );
                    })}
                  </div>
                  <span className="rounded-md bg-surface-2 px-1.5 py-1 font-mono text-[10px] font-bold text-faint uppercase">
                    {popover.sq}
                  </span>
                  <button
                    type="button"
                    className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-faint hover:bg-surface-2 hover:text-ink"
                    onClick={() => setPopover(null)}
                    aria-label="Close"
                  >
                    <X size={13} />
                  </button>
                </div>

                {/* Piece picker grid */}
                <div className="grid grid-cols-6 gap-1">
                  {PIECE_TYPES.map((pt) => {
                    const code = `${popover.color}${pt.code}`;
                    const current = pieces[popover.sq] === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        title={`${popover.color === "w" ? "White" : "Black"} ${pt.name} (${pt.code})`}
                        onClick={() => placeFromPopover(popover.sq, code)}
                        className={cn(
                          "flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border py-1.5 transition-colors",
                          current
                            ? "border-primary bg-primary/12 text-primary-2"
                            : "border-line bg-surface-2/60 text-muted hover:border-line-2 hover:bg-surface-2 hover:text-ink",
                        )}
                      >
                        <img
                          src={`/pieces/${code}.svg`}
                          alt={pt.name}
                          className="h-7 w-7 sm:h-8 sm:w-8"
                          draggable={false}
                        />
                        <span className="font-mono text-[9px] font-bold">{pt.code}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Footer */}
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-2">
                  <span className="text-[10px] text-faint">Keys: K Q R B N P · Esc</span>
                  {pieces[popover.sq] && (
                    <button
                      type="button"
                      onClick={() => onSquareErase(popover.sq)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-danger hover:bg-danger/10"
                    >
                      <Trash2 size={11} /> Remove
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div
            className={cn(
              "mt-3 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-[12px]",
              validation.errors.length
                ? "border-danger/30 bg-danger/5 text-danger"
                : "border-line bg-bg-2 text-ink",
            )}
          >
            {validation.errors.length ? (
              <>
                <TriangleAlert size={14} className="mt-0.5 shrink-0" />
                <div>
                  {validation.errors.map((e) => (
                    <div key={e}>{e}</div>
                  ))}
                </div>
              </>
            ) : (
              <>
                <Check size={14} className="mt-0.5 shrink-0 text-primary" />
                <div>
                  Legal · {pieceCount} pieces · {turn === "w" ? "White" : "Black"} to move
                  {validation.inCheck ? " · in check" : ""}
                </div>
              </>
            )}
          </div>
        </div>

        {/* ---------- Inspector column ---------- */}
        <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-[4.25rem]">
          {/* Mode & palette */}
          <div className="card p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="section-title">Tools</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="btn-ghost px-2 py-1 text-[11px]"
                  onClick={loadStart}
                >
                  <RotateCcw size={12} /> Reset
                </button>
                <button
                  type="button"
                  className="btn-ghost px-2 py-1 text-[11px]"
                  onClick={() => {
                    setPieces({});
                    setPopover(null);
                    setLastDragMove(null);
                    setBrush(null);
                  }}
                >
                  <Trash2 size={12} /> Clear
                </button>
              </div>
            </div>

            <div className="mb-3 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setBrush(null);
                }}
                className={cn(
                  "btn px-2.5 py-2 text-[12px]",
                  brush === null
                    ? "bg-ink text-bg"
                    : "border border-line bg-surface-2 text-muted hover:text-ink",
                )}
              >
                <MousePointerClick size={14} /> Drag & Pick
              </button>
              <button
                type="button"
                onClick={() => {
                  setPopover(null);
                  setBrush(brush === "erase" ? null : "erase");
                }}
                className={cn(
                  "btn px-2.5 py-2 text-[12px]",
                  brush === "erase"
                    ? "border border-danger bg-danger/10 text-danger"
                    : "border border-line bg-surface-2 text-muted hover:text-ink",
                )}
              >
                <Eraser size={14} /> Eraser
              </button>
            </div>

            <div className="mb-1.5 text-[10px] font-semibold tracking-wider text-faint uppercase">
              Quick-stamp palette
            </div>
            <div className="flex flex-col gap-1.5">
              {[WHITE_PALETTE, BLACK_PALETTE].map((row, rIdx) => (
                <div key={rIdx} className="grid grid-cols-6 gap-1">
                  {row.map((code) => {
                    const active = brush === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => {
                          setPopover(null);
                          setBrush(active ? null : code);
                        }}
                        title={`${code[0] === "w" ? "White" : "Black"} ${code[1]}`}
                        aria-label={`${code[0] === "w" ? "White" : "Black"} ${code[1]}`}
                        className={cn(
                          "flex aspect-square cursor-pointer items-center justify-center rounded-lg border transition-colors",
                          active
                            ? "border-primary bg-primary/15 ring-1 ring-primary/40"
                            : rIdx === 1
                              ? "border-line-2 bg-[#e8e7e2] hover:border-primary/50 hover:bg-[#f1f0ec]"
                              : "border-line bg-surface-2/80 hover:border-line-2 hover:bg-surface-2",
                        )}
                      >
                        <img
                          src={`/pieces/${code}.svg`}
                          alt=""
                          className="h-[78%] w-[78%]"
                          draggable={false}
                        />
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            <p className="mt-2.5 text-[11px] leading-relaxed text-faint">
              {brush === null
                ? "Drag any piece to move legally. Click any square to open the White/Black picker. Right-click erases."
                : brush === "erase"
                  ? "Click any square to remove its piece."
                  : "Stamp mode active — click squares to place, click the same piece to remove."}
            </p>
          </div>

          {/* Position settings */}
          <div className="card p-4">
            <div className="section-title mb-3">Position</div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[12.5px] font-medium text-muted">Side to move</span>
              <Segmented
                options={[
                  { value: "w" as const, label: "White" },
                  { value: "b" as const, label: "Black" },
                ]}
                value={turn}
                onChange={setTurn}
              />
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="text-[12.5px] font-medium text-muted">Castling</span>
              <div className="flex gap-1">
                {(["K", "Q", "k", "q"] as const).map((c) => {
                  const ok = eligible[c];
                  const on = effectiveRights[c];
                  return (
                    <button
                      key={c}
                      type="button"
                      disabled={!ok}
                      onClick={() => setRights((r) => ({ ...r, [c]: !r[c] }))}
                      className={cn(
                        "flex h-8 w-8 items-center justify-center rounded-md border font-mono text-[12px] font-bold transition-colors",
                        !ok
                          ? "cursor-not-allowed border-line bg-bg-2 text-faint/40"
                          : on
                            ? "cursor-pointer border-ink bg-ink text-bg"
                            : "cursor-pointer border-line bg-surface-2 text-muted hover:text-ink",
                      )}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* FEN + Actions */}
          <div className="card p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="section-title flex items-center gap-1.5">
                <LayoutGrid size={12} /> FEN
              </span>
              <button type="button" className="btn-ghost px-2 py-1 text-[11px]" onClick={copyFen}>
                <Copy size={12} /> Copy
              </button>
            </div>
            <div className="no-scrollbar overflow-x-auto rounded-lg border border-line bg-bg-2 px-3 py-2 font-mono text-[10.5px] whitespace-nowrap text-muted">
              {validation.fen ?? boardFen}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="btn-primary px-3 py-2 text-[12px]"
                onClick={() =>
                  validation.fen && void navigate({ to: "/train", state: { fen: validation.fen } })
                }
                disabled={!validation.fen}
              >
                <Play size={13} fill="currentColor" /> Play vs bot
              </button>
              <button
                type="button"
                className="btn-soft px-3 py-2 text-[12px]"
                onClick={() =>
                  validation.fen &&
                  void navigate({ to: "/analyze", search: { fen: validation.fen } })
                }
                disabled={!validation.fen}
              >
                <ScanSearch size={13} /> Analyze
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
