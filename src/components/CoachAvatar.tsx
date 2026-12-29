import { cn } from '@/lib/utils';

export type CoachMood = 'idle' | 'thinking' | 'happy' | 'brilliant' | 'warning' | 'mistake' | 'pass';

interface CoachAvatarProps {
  mood: CoachMood;
  message: string;
  sublabel?: string;
  size?: 'sm' | 'md' | 'lg';
  flat?: boolean;
  className?: string;
}

const SPRITES: Record<CoachMood, string> = {
  idle: '/coach/idle.webp',
  thinking: '/coach/thinking.webp',
  happy: '/coach/happy.webp',
  pass: '/coach/happy.webp',
  brilliant: '/coach/brilliant.webp',
  warning: '/coach/mistake.webp',
  mistake: '/coach/mistake.webp',
};

const MOOD_RING: Record<CoachMood, string> = {
  idle: 'border-line-2',
  thinking: 'border-warn',
  happy: 'border-primary',
  pass: 'border-primary',
  brilliant: 'border-brilliant',
  warning: 'border-warn',
  mistake: 'border-danger',
};

const MOOD_ANIM: Record<CoachMood, string> = {
  idle: 'coach-float',
  thinking: 'coach-float',
  happy: 'coach-pop',
  pass: 'coach-pop',
  brilliant: 'coach-pop',
  warning: 'coach-shake',
  mistake: 'coach-shake',
};

const SIZE_CLS = {
  sm: 'h-12 w-12 rounded-xl',
  md: 'h-16 w-16 rounded-xl',
  lg: 'h-[76px] w-[76px] rounded-2xl',
};

// Preload all expression sprites once so mood transitions never flash
let preloaded = false;
function preloadCoachSprites() {
  if (preloaded || typeof Image === 'undefined') return;
  preloaded = true;
  for (const src of new Set(Object.values(SPRITES))) {
    const img = new Image();
    img.src = src;
  }
}

export function CoachAvatar({ mood, message, sublabel = 'Coach', size = 'md', flat = false, className }: CoachAvatarProps) {
  preloadCoachSprites();
  const src = SPRITES[mood];

  return (
    <div className={cn('flex items-start gap-3', className)}>
      <div className="relative shrink-0">
        <div
          key={mood}
          className={cn(
            'relative overflow-hidden border-2 bg-[#1c1c20] transition-colors',
            SIZE_CLS[size],
            MOOD_RING[mood],
            MOOD_ANIM[mood],
          )}
        >
          <img src={src} alt="Live Chess Coach" className="h-full w-full object-cover" draggable={false} />
        </div>
        {mood === 'brilliant' && (
          <span className="animate-pop absolute -top-1 -right-1 rounded-full bg-brilliant px-1.5 py-0.5 text-[9.5px] font-black text-[#082f49]">
            !!
          </span>
        )}
        {mood === 'pass' && (
          <span className="animate-pop absolute -top-1 -right-1 rounded-full bg-primary px-1.5 py-0.5 text-[9.5px] font-black text-primary-ink">
            ✓
          </span>
        )}
      </div>

      <div className={cn('min-w-0 flex-1', flat ? 'py-0.5' : 'rounded-lg border border-line bg-surface px-3 py-2')}>
        <div className="mb-0.5 flex items-center justify-between gap-2">
          <span className="truncate text-[10px] font-semibold tracking-wider text-faint uppercase">{sublabel}</span>
          {mood === 'thinking' && <span className="text-[10px] font-medium text-warn">Your turn</span>}
        </div>
        <p className="text-[12.5px] leading-relaxed text-ink">{message}</p>
      </div>
    </div>
  );
}
