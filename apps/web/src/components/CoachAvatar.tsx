import { Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSettings } from "@/context/SettingsContext";
import { speakCoachText, stopCoachSpeech } from "@/lib/coach-voice";
import { cn } from "@/lib/utils";

export type CoachMood =
  | "idle"
  | "thinking"
  | "happy"
  | "brilliant"
  | "warning"
  | "mistake"
  | "pass";

interface CoachAvatarProps {
  mood: CoachMood;
  message: string;
  /** Optional conversational line spoken by the coach (falls back to `message` on manual click). */
  spokenText?: string | null;
  /** Only auto-speak when true (never narrates passive UI / Overview / catalog text). */
  autoSpeak?: boolean;
  /** Change this key when a genuinely new coaching moment happens. */
  speakKey?: string | number | null;
  sublabel?: string;
  size?: "sm" | "md" | "lg";
  flat?: boolean;
  className?: string;
}

const SPRITES: Record<CoachMood, string> = {
  idle: "/coach/idle.webp",
  thinking: "/coach/thinking.webp",
  happy: "/coach/happy.webp",
  pass: "/coach/happy.webp",
  brilliant: "/coach/brilliant.webp",
  warning: "/coach/mistake.webp",
  mistake: "/coach/mistake.webp",
};

const MOOD_RING: Record<CoachMood, string> = {
  idle: "border-line-2",
  thinking: "border-warn",
  happy: "border-primary",
  pass: "border-primary",
  brilliant: "border-brilliant",
  warning: "border-warn",
  mistake: "border-danger",
};

const MOOD_ANIM: Record<CoachMood, string> = {
  idle: "coach-float",
  thinking: "coach-float",
  happy: "coach-pop",
  pass: "coach-pop",
  brilliant: "coach-pop",
  warning: "coach-shake",
  mistake: "coach-shake",
};

const SIZE_CLS = {
  sm: "h-12 w-12 rounded-xl",
  md: "h-16 w-16 rounded-xl",
  lg: "h-[76px] w-[76px] rounded-2xl",
};

// Defer preloading secondary mood sprites until browser idle so initial paint stays instant
let preloaded = false;
function preloadCoachSprites() {
  if (preloaded || typeof window === "undefined" || typeof Image === "undefined") return;
  preloaded = true;
  const run = () => {
    for (const src of new Set(Object.values(SPRITES))) {
      const img = new Image();
      img.decoding = "async";
      img.src = src;
    }
  };
  if ("requestIdleCallback" in window) {
    (window as Window & { requestIdleCallback: (cb: () => void) => number }).requestIdleCallback(
      run,
    );
  } else {
    setTimeout(run, 1500);
  }
}

export function CoachAvatar({
  mood,
  message,
  spokenText,
  autoSpeak = false,
  speakKey,
  sublabel = "Coach",
  size = "md",
  flat = false,
  className,
}: CoachAvatarProps) {
  preloadCoachSprites();
  const { settings } = useSettings();
  const [speaking, setSpeaking] = useState(false);
  const lastKeyRef = useRef<string | number | null>(null);
  const src = SPRITES[mood];

  // Cancel any in-flight coach voice on unmount
  useEffect(() => {
    return () => stopCoachSpeech();
  }, []);

  const handleSpeak = async () => {
    if (speaking) {
      stopCoachSpeech();
      setSpeaking(false);
      return;
    }
    const line = spokenText || message;
    if (!line) return;
    setSpeaking(true);
    try {
      await speakCoachText(line, {
        voiceId: settings.voiceId,
        reactionKey:
          mood === "brilliant" || mood === "pass" || mood === "mistake" ? mood : undefined,
      });
    } catch {
      /* ignore TTS failures silently */
    } finally {
      setSpeaking(false);
    }
  };

  // Smart contextual auto-speak: ONLY speaks when `autoSpeak` is explicitly opted in,
  // `spokenText` is non-null, and `speakKey` represents a new coaching event.
  // Debounced so stepping rapidly with arrow keys only speaks where you pause!
  useEffect(() => {
    if (!settings.voiceEnabled || !settings.voiceAutoSpeak) return;
    if (!autoSpeak || !spokenText) return;
    const key = speakKey ?? spokenText;
    if (key === lastKeyRef.current) return;
    lastKeyRef.current = key;

    let alive = true;
    const timer = setTimeout(() => {
      if (!alive) return;
      setSpeaking(true);
      void speakCoachText(spokenText, {
        voiceId: settings.voiceId,
        reactionKey:
          mood === "brilliant" || mood === "pass" || mood === "mistake" ? mood : undefined,
      })
        .catch(() => undefined)
        .finally(() => {
          if (alive) setSpeaking(false);
        });
    }, 280);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [
    autoSpeak,
    spokenText,
    speakKey,
    mood,
    settings.voiceEnabled,
    settings.voiceAutoSpeak,
    settings.voiceId,
  ]);

  return (
    <div className={cn("flex items-start gap-3", className)}>
      <div className="relative shrink-0">
        <div
          key={mood}
          className={cn(
            "relative overflow-hidden border-2 bg-[#1c1c20] transition-colors",
            SIZE_CLS[size],
            MOOD_RING[mood],
            MOOD_ANIM[mood],
          )}
        >
          <img
            src={src}
            alt="Live Chess Coach"
            width={76}
            height={76}
            decoding="async"
            className="h-full w-full object-cover"
            draggable={false}
          />
        </div>
        {mood === "brilliant" && (
          <span className="animate-pop absolute -top-1 -right-1 rounded-full bg-brilliant px-1.5 py-0.5 text-[9.5px] font-black text-[#082f49]">
            !!
          </span>
        )}
        {mood === "pass" && (
          <span className="animate-pop absolute -top-1 -right-1 rounded-full bg-primary px-1.5 py-0.5 text-[9.5px] font-black text-primary-ink">
            ✓
          </span>
        )}
      </div>

      <div
        className={cn(
          "min-w-0 flex-1",
          flat ? "py-0.5" : "rounded-lg border border-line bg-surface px-3 py-2",
        )}
      >
        <div className="mb-0.5 flex items-center justify-between gap-2">
          <span className="truncate text-[10px] font-semibold tracking-wider text-faint uppercase">
            {sublabel}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            {mood === "thinking" && (
              <span className="text-[10px] font-medium text-warn">Your turn</span>
            )}
            {settings.voiceEnabled && (
              <button
                type="button"
                onClick={() => void handleSpeak()}
                className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-faint transition-colors hover:bg-surface-2 hover:text-ink"
                title={speaking ? "Stop coach voice" : "Listen to coach"}
                aria-label={speaking ? "Stop coach voice" : "Listen to coach"}
              >
                {speaking ? (
                  <Square size={10} className="fill-current text-primary" />
                ) : (
                  <Volume2 size={12} />
                )}
              </button>
            )}
          </div>
        </div>
        <p className="text-[12.5px] leading-relaxed text-ink">{message}</p>
      </div>
    </div>
  );
}
