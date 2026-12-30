import type { SoundName } from "@/engine/chess-utils";

export type { SoundName };

const NAMES: SoundName[] = [
  "move",
  "capture",
  "castle",
  "check",
  "promote",
  "end",
  "illegal",
  "start",
  "brilliant",
];

let enabled = true;
let volume = 0.6;
let ctx: AudioContext | null = null;
const buffers = new Map<SoundName, AudioBuffer>();

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext || (window as any).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    try {
      ctx = new AC();
    } catch {
      return null;
    }
  }
  return ctx;
}

async function loadSound(name: SoundName): Promise<AudioBuffer | null> {
  if (buffers.has(name)) return buffers.get(name)!;
  const c = getCtx();
  if (!c) return null;
  try {
    const res = await fetch(`/sounds/${name}.mp3`);
    if (!res.ok) return null;
    const data = await res.arrayBuffer();
    const buf = await c.decodeAudioData(data);
    buffers.set(name, buf);
    return buf;
  } catch {
    return null;
  }
}

export function preloadSounds() {
  for (const n of NAMES) void loadSound(n);
}

/** Call from a user gesture so mobile browsers allow audio playback. */
export function unlockAudio() {
  const c = getCtx();
  if (!c) return;
  if (c.state === "suspended") void c.resume();
  preloadSounds();
}

export function setSoundEnabled(v: boolean) {
  enabled = v;
}

export function setSoundVolume(v: number) {
  volume = Math.max(0, Math.min(1, v));
}

export function playSound(name: SoundName, opts: { delayMs?: number; gain?: number } = {}) {
  if (!enabled) return;
  const c = getCtx();
  if (!c) return;
  if (c.state === "suspended") void c.resume();
  const run = (buf: AudioBuffer | null) => {
    if (!buf) return;
    try {
      const src = c.createBufferSource();
      src.buffer = buf;
      const g = c.createGain();
      g.gain.value = volume * (opts.gain ?? 1);
      src.connect(g).connect(c.destination);
      src.start(c.currentTime + (opts.delayMs ?? 0) / 1000);
    } catch {
      /* ignore */
    }
  };
  const cached = buffers.get(name);
  if (cached) {
    run(cached);
    if (name === "castle") playSound("move", { delayMs: 90, gain: 0.85 });
  } else {
    void loadSound(name).then((buf) => {
      run(buf);
      if (name === "castle" && buf) playSound("move", { delayMs: 90, gain: 0.85 });
    });
  }
}
