import { Loader2, X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CLASS_META, type MoveClass } from "@/engine/metrics";
import { cn } from "@/lib/utils";

export function Spinner({ size = 15, className }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={cn("animate-spin", className)} />;
}

export function AccuracyRing({
  value,
  color = "var(--lc-ink)",
  size = 72,
  label,
  sublabel,
}: {
  value: number | null;
  color?: string;
  size?: number;
  label?: string;
  sublabel?: string;
}) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value ?? 0));
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative" style={{ width: size, height: size }}>
        <svg viewBox="0 0 72 72" className="h-full w-full -rotate-90">
          <circle
            cx="36"
            cy="36"
            r={r}
            fill="none"
            stroke="var(--lc-ring-track)"
            strokeWidth="5.5"
          />
          <circle
            cx="36"
            cy="36"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="5.5"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={value === null ? c : c * (1 - pct / 100)}
            className="transition-[stroke-dashoffset] duration-500"
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center text-[15px] font-bold tracking-tight tabular-nums text-ink">
          {value === null ? "—" : `${Math.round(value)}%`}
        </div>
      </div>
      {label && <div className="text-[12px] font-semibold text-ink">{label}</div>}
      {sublabel && <div className="text-[10px] text-faint">{sublabel}</div>}
    </div>
  );
}

export function ClassBadge({ cls, size = "md" }: { cls: MoveClass; size?: "sm" | "md" }) {
  const m = CLASS_META[cls];
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-md font-extrabold"
      style={{
        color: "#0b0d0e",
        background: m.color,
        width: size === "sm" ? 18 : 22,
        height: size === "sm" ? 18 : 22,
        fontSize: size === "sm" ? 9.5 : 11,
      }}
      title={m.label}
    >
      {m.symbol}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  children,
  title,
  maxWidth = "max-w-md",
}: {
  open: boolean;
  onClose?: () => void;
  children: ReactNode;
  title?: ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const node = (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-6 dark:bg-black/75"
      onClick={onClose}
    >
      <div
        className={cn(
          "animate-pop w-full rounded-t-2xl border border-line-2 bg-surface shadow-2xl sm:rounded-xl",
          maxWidth,
        )}
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-line-2 sm:hidden" />
        {title && (
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <h3 className="text-[14px] font-bold text-ink">{title}</h3>
            {onClose && (
              <button className="icon-btn h-8 w-8" onClick={onClose} aria-label="Close">
                <X size={15} />
              </button>
            )}
          </div>
        )}
        <div className="max-h-[82dvh] overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(node, document.body) : node;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: Array<{ value: T; label: ReactNode }>;
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("inline-flex rounded-lg border border-line bg-surface-2 p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "flex-1 cursor-pointer rounded-md px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors",
            value === o.value
              ? "bg-surface font-semibold text-ink shadow-xs"
              : "text-muted hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-surface-2 text-muted">
        {icon}
      </div>
      <div className="text-[13px] font-semibold text-ink">{title}</div>
      <div className="max-w-xs text-[12px] leading-relaxed text-faint">{text}</div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-surface-3", className)}>
      <div
        className="h-full rounded-full bg-primary transition-[width] duration-300"
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}
