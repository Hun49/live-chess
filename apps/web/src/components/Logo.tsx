import { cn } from "@/lib/utils";

export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={cn("shrink-0", className)}
      aria-hidden="true"
    >
      <rect x="0" y="0" width="64" height="64" rx="16" className="fill-ink" />
      <path
        d="M15 27.5c0-.9.95-1.45 1.72-1l7.1 4.2c.62.37 1.4.3 1.95-.17l5.3-4.6c.55-.47 1.37-.45 1.9.05l4.8 4.55c.55.47 1.33.55 1.95.18l7.1-4.2c.77-.45 1.72.1 1.72 1v16c0 .62-.5 1.12-1.12 1.12H16.12c-.62 0-1.12-.5-1.12-1.12v-16Z"
        className="fill-bg"
      />
      <rect x="18.5" y="46.2" width="27" height="3.4" rx="1.7" className="fill-bg" />
      <path
        d="M20.5 36.4h6l2.6 3.8 3.5-8.2 3.2 7 1.7-2.6H43.5"
        className="stroke-primary"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Logo({
  size = 32,
  subtitle = true,
  className,
}: {
  size?: number;
  subtitle?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2.5 whitespace-nowrap", className)}>
      <LogoMark size={size} />
      <div className="leading-none">
        <div className="text-[16px] font-bold tracking-[-0.02em] text-ink">
          Live<span className="text-primary">Chess</span>
        </div>
        {subtitle && (
          <div className="mt-1 text-[9px] font-semibold tracking-[0.12em] text-faint uppercase">
            Analyze · Train
          </div>
        )}
      </div>
    </div>
  );
}
