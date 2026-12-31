import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { CLASS_META, type MoveClass } from "@/engine/metrics";
import { clamp } from "@/lib/utils";

export type PieceColor = "w" | "b";

export interface BoardArrow {
  from: string;
  to: string;
  color?: string;
}

interface BoardProps {
  fen: string;
  orientation?: "white" | "black";
  lastMove?: { from: string; to: string } | null;
  checkSquare?: string | null;
  arrows?: BoardArrow[];
  /** Which side may be picked up and moved. */
  movable?: PieceColor | "both" | "none";
  /** Called when the user drops/clicks onto a legal destination (from getDests). */
  onMove?: (from: string, to: string) => void;
  /** Called when a dragged piece is dropped on an illegal destination. */
  onIllegalDrop?: (from: string, to: string) => void;
  /** Legal destinations for a square (used for dots + validation). */
  getDests?: (from: string) => string[];
  /** Editor mode: called on square click (with onMove also set, enables click-to-spawn + drag-to-move). */
  onSquareClick?: (square: string) => void;
  /** Editor mode: called on right-click (erases the square). */
  onSquareErase?: (square: string) => void;
  /** Editor mode: extra highlight on this square. */
  selectedSquare?: string | null;
  /** Extra tinted squares. */
  highlights?: Array<{
    square: string;
    kind: "hint" | "error" | "selected" | "hanging" | "threat";
  }>;
  /** Move-classification badge/animation on a destination square. */
  fxSquare?: { square: string; kind: MoveClass | "error"; nonce?: number } | null;
  coords?: boolean;
  className?: string;
}

const FILES = "abcdefgh";

export function fenToPieces(fen: string): Record<string, string> {
  const pieces: Record<string, string> = {};
  const rows = fen.split(" ")[0]?.split("/") ?? [];
  for (let r = 0; r < 8 && r < rows.length; r++) {
    let file = 0;
    for (const ch of rows[r]) {
      if (/\d/.test(ch)) {
        file += Number(ch);
      } else if (/[a-zA-Z]/.test(ch)) {
        if (file > 7) break;
        const color = ch === ch.toUpperCase() ? "w" : "b";
        pieces[`${FILES[file]}${8 - r}`] = `${color}${ch.toUpperCase()}`;
        file++;
      }
    }
  }
  return pieces;
}

function squareCenter(square: string, orientation: "white" | "black") {
  const file = FILES.indexOf(square[0]);
  const rank = Number(square[1]);
  const col = orientation === "white" ? file : 7 - file;
  const row = orientation === "white" ? 8 - rank : rank - 1;
  return { x: col + 0.5, y: row + 0.5 };
}

function ArrowShape({
  from,
  to,
  color,
  orientation,
}: {
  from: string;
  to: string;
  color: string;
  orientation: "white" | "black";
}) {
  if (from === to) return null;
  const a = squareCenter(from, orientation);
  const b = squareCenter(to, orientation);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const start = { x: a.x + ux * 0.3, y: a.y + uy * 0.3 };
  const tip = { x: b.x - ux * 0.14, y: b.y - uy * 0.14 };
  const head = Math.min(0.32, len * 0.42);
  const headWidth = 0.18;
  const baseX = tip.x - ux * head;
  const baseY = tip.y - uy * head;
  return (
    <g>
      <line
        x1={start.x}
        y1={start.y}
        x2={baseX}
        y2={baseY}
        stroke={color}
        strokeWidth={0.13}
        strokeLinecap="round"
        opacity={0.82}
      />
      <polygon
        points={`${tip.x},${tip.y} ${baseX - uy * headWidth},${baseY + ux * headWidth} ${baseX + uy * headWidth},${baseY - ux * headWidth}`}
        fill={color}
        opacity={0.88}
      />
    </g>
  );
}

export function Board({
  fen,
  orientation = "white",
  lastMove = null,
  checkSquare = null,
  arrows = [],
  movable = "none",
  onMove,
  onIllegalDrop,
  getDests,
  onSquareClick,
  onSquareErase,
  selectedSquare = null,
  highlights = [],
  fxSquare = null,
  coords = true,
  className,
}: BoardProps) {
  const boardRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<{
    from: string;
    piece: string;
    x: number;
    y: number;
    size: number;
  } | null>(null);
  const dragRef = useRef<{
    from: string;
    startX: number;
    startY: number;
    moved: boolean;
    pointerId: number;
    size: number;
  } | null>(null);
  const emptyTapRef = useRef<{
    sq: string;
    startX: number;
    startY: number;
    pointerId: number;
  } | null>(null);

  const pieces = useMemo(() => fenToPieces(fen), [fen]);
  const editorMode = !!onSquareClick;
  const hybridMode = editorMode && !!onMove && movable !== "none";

  useEffect(() => {
    setSelected(null);
    setDrag(null);
    dragRef.current = null;
    emptyTapRef.current = null;
  }, [fen, orientation]);

  const canPick = (square: string): boolean => {
    const piece = pieces[square];
    if (!piece || !onMove || movable === "none") return false;
    if (movable === "both") return true;
    return piece[0] === movable;
  };

  // In hybrid editor mode, show legal dots only while actively dragging a piece.
  const activeDotSquare = hybridMode ? (drag?.from ?? null) : selected;
  const dests = useMemo(
    () => (activeDotSquare && getDests ? getDests(activeDotSquare) : []),
    [activeDotSquare, getDests],
  );
  const destSet = useMemo(() => new Set(dests), [dests]);

  const squareFromPoint = (clientX: number, clientY: number): string | null => {
    const el = boardRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return null;
    const col = clamp(Math.floor((x / rect.width) * 8), 0, 7);
    const row = clamp(Math.floor((y / rect.height) * 8), 0, 7);
    const file = orientation === "white" ? col : 7 - col;
    const rank = orientation === "white" ? 8 - row : row + 1;
    return `${FILES[file]}${rank}`;
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (editorMode && !hybridMode) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const sq = squareFromPoint(e.clientX, e.clientY);
    if (!sq) return;

    if (!hybridMode && selected && destSet.has(sq) && onMove) {
      const from = selected;
      setSelected(null);
      setDrag(null);
      dragRef.current = null;
      onMove(from, sq);
      return;
    }

    if (canPick(sq)) {
      if (!hybridMode && selected === sq) {
        setSelected(null);
        return;
      }
      e.preventDefault();
      try {
        boardRef.current?.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      const size = boardRef.current ? boardRef.current.getBoundingClientRect().width / 8 : 56;
      if (!hybridMode) setSelected(sq);
      dragRef.current = {
        from: sq,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        pointerId: e.pointerId,
        size,
      };
      return;
    }

    if (hybridMode) {
      emptyTapRef.current = { sq, startX: e.clientX, startY: e.clientY, pointerId: e.pointerId };
      return;
    }

    setSelected(null);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > 5) d.moved = true;
    if (!d.moved) return;
    const piece = pieces[d.from];
    if (!piece) return;
    setDrag({ from: d.from, piece, x: e.clientX, y: e.clientY, size: d.size });
  };

  const finishPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const tap = emptyTapRef.current;
    if (tap && tap.pointerId === e.pointerId) {
      emptyTapRef.current = null;
      if (Math.hypot(e.clientX - tap.startX, e.clientY - tap.startY) <= 6 && onSquareClick) {
        const sq = squareFromPoint(e.clientX, e.clientY);
        if (sq) onSquareClick(sq);
      }
      return;
    }

    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    try {
      boardRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const wasMoved = d.moved;
    setDrag(null);

    if (!wasMoved) {
      if (hybridMode && onSquareClick) {
        onSquareClick(d.from);
      }
      return;
    }

    const target = squareFromPoint(e.clientX, e.clientY);
    if (target && target !== d.from && onMove) {
      const legal = getDests ? getDests(d.from) : [];
      if (legal.includes(target)) {
        setSelected(null);
        onMove(d.from, target);
      } else {
        onIllegalDrop?.(d.from, target);
      }
    }
  };

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onSquareClick || hybridMode) return;
    const sq = squareFromPoint(e.clientX, e.clientY);
    if (sq) onSquareClick(sq);
  };

  const orderedSquares: string[] = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const file = orientation === "white" ? col : 7 - col;
      const rank = orientation === "white" ? 8 - row : row + 1;
      orderedSquares.push(`${FILES[file]}${rank}`);
    }
  }

  const extra = new Map<string, string>();
  for (const h of highlights) extra.set(h.square, h.kind);

  return (
    <>
      <div
        ref={boardRef}
        className={`board-wrap ${className ?? ""}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onClick={editorMode && !hybridMode ? handleEditorClick : undefined}
        onContextMenu={(e) => {
          if (!editorMode) return;
          e.preventDefault();
          if (onSquareErase) {
            const sq = squareFromPoint(e.clientX, e.clientY);
            if (sq) onSquareErase(sq);
          }
        }}
      >
        <div className="grid h-full w-full grid-cols-8 grid-rows-8">
          {orderedSquares.map((sq) => {
            const fileIdx = FILES.indexOf(sq[0]);
            const rank = Number(sq[1]);
            const isLight = (fileIdx + rank) % 2 === 0;
            const piece = pieces[sq];
            const isLast = lastMove && (lastMove.from === sq || lastMove.to === sq);
            const isSelected = editorMode
              ? selectedSquare === sq || drag?.from === sq
              : selected === sq;
            const isDest = activeDotSquare !== null && destSet.has(sq);
            const isCheck = checkSquare === sq;
            const extraKind = extra.get(sq);
            const hidden = drag && drag.from === sq;
            const showFile = coords && (orientation === "white" ? rank === 1 : rank === 8);
            const showRank = coords && (orientation === "white" ? fileIdx === 0 : fileIdx === 7);
            const coordColor = isLight ? "#6f8d52" : "#f0f1d8";

            return (
              <div key={sq} className={`board-sq ${isLight ? "light" : "dark"}`} data-square={sq}>
                {isLast && <div className="pointer-events-none absolute inset-0 bg-[#f6f669]/45" />}
                {isSelected && (
                  <div className="pointer-events-none absolute inset-0 bg-[#f6f669]/55" />
                )}
                {extraKind === "selected" && (
                  <div className="pointer-events-none absolute inset-0 bg-[#f6f669]/55" />
                )}
                {extraKind === "hint" && (
                  <div className="pointer-events-none absolute inset-0 bg-[#10b981]/35" />
                )}
                {extraKind === "error" && (
                  <div className="pointer-events-none absolute inset-0 bg-[#ef4444]/40" />
                )}
                {extraKind === "hanging" && (
                  <div
                    className="pointer-events-none absolute inset-0.5 z-15 rounded-[3px] border-2 border-dashed border-[#ef4444] bg-[#ef4444]/22"
                    title="Hanging (undefended piece)"
                  />
                )}
                {extraKind === "threat" && (
                  <div
                    className="pointer-events-none absolute inset-0.5 z-15 rounded-[3px] border-2 border-dashed border-[#f59e0b] bg-[#f59e0b]/20"
                    title="Attacked by a lower-value piece"
                  />
                )}
                {isCheck && <div className="board-check" />}
                {fxSquare?.square === sq && fxSquare.kind === "brilliant" && (
                  <div
                    key={`fx-${fxSquare.nonce ?? sq}`}
                    className="pointer-events-none absolute inset-0 z-25"
                  >
                    <div className="board-brilliant-tint" />
                    <div className="board-brilliant-sheen" />
                    <div className="board-brilliant-ring" />
                    <div className="board-brilliant-ring-2" />
                    <span
                      className="board-brilliant-spark"
                      style={{ "--sx": "-30px", "--sy": "-28px" } as CSSProperties}
                    />
                    <span
                      className="board-brilliant-spark"
                      style={{ "--sx": "30px", "--sy": "-26px" } as CSSProperties}
                    />
                    <span
                      className="board-brilliant-spark"
                      style={{ "--sx": "-28px", "--sy": "28px" } as CSSProperties}
                    />
                    <span
                      className="board-brilliant-spark"
                      style={{ "--sx": "28px", "--sy": "28px" } as CSSProperties}
                    />
                    <span
                      className="board-brilliant-spark"
                      style={{ "--sx": "0px", "--sy": "-34px" } as CSSProperties}
                    />
                    <span
                      className="board-brilliant-spark"
                      style={{ "--sx": "34px", "--sy": "2px" } as CSSProperties}
                    />
                    <div className="board-brilliant-badge">!!</div>
                  </div>
                )}
                {fxSquare?.square === sq && fxSquare.kind === "error" && (
                  <div className="pointer-events-none absolute inset-0 bg-[#ef4444]/40" />
                )}
                {fxSquare?.square === sq &&
                  fxSquare.kind !== "brilliant" &&
                  fxSquare.kind !== "error" && (
                    <div
                      key={`badge-${fxSquare.nonce ?? sq}`}
                      className="board-class-badge"
                      style={{
                        background: CLASS_META[fxSquare.kind].color,
                        color: "#0b0d0e",
                      }}
                      title={CLASS_META[fxSquare.kind].label}
                    >
                      {CLASS_META[fxSquare.kind].symbol}
                    </div>
                  )}
                {showFile && (
                  <span
                    className="board-coord"
                    style={{ color: coordColor, right: "4px", bottom: "3px" }}
                  >
                    {sq[0]}
                  </span>
                )}
                {showRank && (
                  <span
                    className="board-coord"
                    style={{ color: coordColor, left: "4px", top: "3px" }}
                  >
                    {sq[1]}
                  </span>
                )}
                {piece && !hidden && (
                  <img
                    className={`board-piece relative z-10 ${fxSquare?.square === sq && fxSquare.kind === "brilliant" ? "board-piece-pop" : ""}`}
                    src={`/pieces/${piece}.svg`}
                    alt=""
                    decoding="async"
                    draggable={false}
                  />
                )}
                {isDest && <div className={`board-dot relative z-20 ${piece ? "capture" : ""}`} />}
              </div>
            );
          })}
        </div>
        {arrows.length > 0 && (
          <svg
            className="pointer-events-none absolute inset-0 z-30 h-full w-full"
            viewBox="0 0 8 8"
            aria-hidden="true"
          >
            {arrows.map((a, i) => (
              <ArrowShape
                key={`${a.from}${a.to}${i}`}
                from={a.from}
                to={a.to}
                color={a.color ?? "#059669"}
                orientation={orientation}
              />
            ))}
          </svg>
        )}
      </div>
      {drag && (
        <img
          className="board-drag"
          src={`/pieces/${drag.piece}.svg`}
          alt=""
          draggable={false}
          style={{ left: drag.x, top: drag.y, width: drag.size, height: drag.size }}
        />
      )}
    </>
  );
}
