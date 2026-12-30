const TTS_DB_NAME = "livechess-tts-cache";
const TTS_STORE = "audio";
const MAX_TTS_ENTRIES = 220;

export interface VoiceOption {
  id: string;
  label: string;
  accent: string;
  grade: string;
}

/** Top-graded Kokoro-82M v1.0 voices only (omits low-graded voices like am_adam F+). */
export const COACH_VOICES: VoiceOption[] = [
  { id: "af_heart", label: "Heart", accent: "US · Warm Natural", grade: "A" },
  { id: "af_bella", label: "Bella", accent: "US · Expressive", grade: "A-" },
  { id: "bf_emma", label: "Emma", accent: "UK · Crisp Coach", grade: "B-" },
  { id: "am_michael", label: "Michael", accent: "US · Male Coach", grade: "C+" },
  { id: "am_fenrir", label: "Fenrir", accent: "US · Energetic", grade: "C+" },
  { id: "bm_george", label: "George", accent: "UK · Classic", grade: "C" },
  { id: "bm_fable", label: "Fable", accent: "UK · Storyteller", grade: "C" },
];

const PIECE_WORDS: Record<string, string> = {
  K: "King",
  Q: "Queen",
  R: "Rook",
  B: "Bishop",
  N: "Knight",
};

const RANK_WORDS: Record<string, string> = {
  "1": "1",
  "2": "2",
  "3": "3",
  "4": "4",
  "5": "5",
  "6": "6",
  "7": "7",
  "8": "8",
};

/** Speak squares crisply ("b5", "f7") while keeping normal words intact. */
function speakSquare(sq: string): string {
  const f = sq[0]?.toUpperCase() ?? "";
  const r = RANK_WORDS[sq[1]] ?? sq[1] ?? "";
  // Phonetic nudge so Kokoro doesn't swallow "a4" / "e4" / "b5"
  return `${f === "A" ? "ay" : f}-${r}`;
}

/**
 * Convert chess SAN notation, castling, promotions, and symbols into natural
 * spoken English so TTS sounds like a real chess coach instead of spelling letters.
 */
export function sanitizeChessTextForSpeech(input: string): string {
  let out = input;
  // Strip noisy punctuation badges & parenthetical technical suffixes
  out = out.replace(/!!/g, "").replace(/\?!/g, "").replace(/\?\?/g, "").replace(/★/g, "");
  out = out.replace(/\s*\(lost\s*~?\d+%\s*win chance\)/gi, "");
  out = out.replace(/\s*\(dropped\s*~?\d+%\s*win chance\)/gi, "");
  out = out.replace(/\s*\(d\d+\)/gi, "");
  out = out.replace(/~/g, "about ");
  // Castling first
  out = out.replace(/\bO-O-O\b/g, "castles queenside").replace(/\bO-O\b/g, "castles kingside");
  // Evaluations like +2.4, -1.8, +M3
  out = out.replace(/\+M(\d+)/g, "mate in $1").replace(/-M(\d+)/g, "mated in $1");
  out = out.replace(
    /([+-])(\d+\.\d+)/g,
    (_, sign, num) => `${sign === "+" ? "plus" : "minus"} ${num}`,
  );
  // Move numbers "16. " or "9... " (require whitespace after dots so decimals like 2.4 stay intact!)
  out = out.replace(/(?:^|\s)(\d+)\.{1,3}\s+/g, " ");
  // Piece moves like Nxb5+, Bxd7+, Rd8#, Qf3, Nbd7
  out = out.replace(
    /\b([KQRBN])([a-h1-8]?)(x?)([a-h][1-8])(=[QRBN])?([+#]?)/g,
    (_, piece, dis, cap, sq, promo, chk) => {
      const pName = PIECE_WORDS[piece] ?? piece;
      const dStr = dis ? ` ${dis}` : "";
      const cStr = cap ? " takes" : " to";
      const promoStr = promo ? ` promotes to ${PIECE_WORDS[promo[1]] ?? promo[1]}` : "";
      const chkStr = chk === "#" ? ", checkmate" : chk === "+" ? ", check" : "";
      return `${pName}${dStr}${cStr} ${speakSquare(sq)}${promoStr}${chkStr}`;
    },
  );
  // Pawn captures like exd5+, cxb5, e8=Q#
  out = out.replace(/\b([a-h])x([a-h][1-8])(=[QRBN])?([+#]?)/g, (_, f, sq, promo, chk) => {
    const promoStr = promo ? ` promotes to ${PIECE_WORDS[promo[1]] ?? promo[1]}` : "";
    const chkStr = chk === "#" ? ", checkmate" : chk === "+" ? ", check" : "";
    return `${f === "a" ? "ay" : f} takes ${speakSquare(sq)}${promoStr}${chkStr}`;
  });
  out = out.replace(/\b([a-h][1-8])=([QRBN])([+#]?)/g, (_, sq, piece, chk) => {
    const chkStr = chk === "#" ? ", checkmate" : chk === "+" ? ", check" : "";
    return `${speakSquare(sq)} promotes to ${PIECE_WORDS[piece] ?? piece}${chkStr}`;
  });
  // Standalone square mentions like "f7 square" or "on b5"
  out = out.replace(
    /\b(on|to|at|from|toward)\s+([a-h][1-8])\b/gi,
    (_, prep, sq) => `${prep} ${speakSquare(sq)}`,
  );
  // Clean remaining symbols
  out = out.replace(/#/g, ", checkmate").replace(/([a-h][1-8])\+/g, "$1, check");
  out = out
    .replace(/\s+—\s+/g, ", ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return out;
}

// ---------- IndexedDB Cache (never regenerate the same sentence twice) ----------
let dbPromise: Promise<IDBDatabase | null> | null = null;
function openTtsDb(): Promise<IDBDatabase | null> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        if (typeof indexedDB === "undefined") return resolve(null);
        const req = indexedDB.open(TTS_DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(TTS_STORE)) db.createObjectStore(TTS_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

async function getCachedClip(key: string): Promise<Blob | null> {
  try {
    const db = await openTtsDb();
    if (!db) return null;
    return await new Promise((resolve) => {
      const tx = db.transaction(TTS_STORE, "readonly");
      const req = tx.objectStore(TTS_STORE).get(key);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function putCachedClip(key: string, blob: Blob): Promise<void> {
  try {
    const db = await openTtsDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(TTS_STORE, "readwrite");
      tx.objectStore(TTS_STORE).put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    const cnt = await getVoiceCacheCount();
    if (cnt > MAX_TTS_ENTRIES) {
      let del = cnt - MAX_TTS_ENTRIES;
      const tx = db.transaction(TTS_STORE, "readwrite");
      const req = tx.objectStore(TTS_STORE).openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur || del <= 0) return;
        cur.delete();
        del--;
        cur.continue();
      };
    }
  } catch {
    /* best-effort */
  }
}

export async function getVoiceCacheCount(): Promise<number> {
  try {
    const db = await openTtsDb();
    if (!db) return 0;
    return await new Promise((resolve) => {
      const tx = db.transaction(TTS_STORE, "readonly");
      const req = tx.objectStore(TTS_STORE).count();
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => resolve(0);
    });
  } catch {
    return 0;
  }
}

export async function clearVoiceCache(): Promise<void> {
  try {
    const db = await openTtsDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(TTS_STORE, "readwrite");
      const req = tx.objectStore(TTS_STORE).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    });
  } catch {
    /* ignore */
  }
}

// ---------- Kokoro-82M Lazy Loader + Cancellation Sequence ----------
let ttsInstance: any = null;
let ttsLoadPromise: Promise<any> | null = null;
let activeAudio: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let speechSeq = 0;

export type TtsProgressCb = (pct: number, status: string) => void;

const HF_KOKORO_PREFIX = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/";
let fetchPatched = false;

/** Route Kokoro-82M HuggingFace requests through our same-origin Worker proxy to prevent CORS/COEP errors. */
function installKokoroFetchProxy(): void {
  if (fetchPatched || typeof window === "undefined" || typeof window.fetch !== "function") return;
  fetchPatched = true;
  const origFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr.startsWith(HF_KOKORO_PREFIX)) {
      const rel = urlStr.slice(HF_KOKORO_PREFIX.length);
      return origFetch(`/api/tts-model/${rel}`, { ...init, credentials: "same-origin" });
    }
    return origFetch(input, init);
  };
}

export async function ensureKokoroLoaded(onProgress?: TtsProgressCb): Promise<any> {
  if (ttsInstance) return ttsInstance;
  if (ttsLoadPromise) return ttsLoadPromise;
  ttsLoadPromise = (async () => {
    installKokoroFetchProxy();
    onProgress?.(5, "Loading voice runtime…");
    const mod = await import("kokoro-js");
    const hasWebGpu = typeof navigator !== "undefined" && "gpu" in navigator;
    const device = hasWebGpu ? "webgpu" : "wasm";
    onProgress?.(10, `Downloading Kokoro-82M (${device.toUpperCase()})…`);
    const tts = await mod.KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
      // Highest fidelity fp32 on WebGPU; compact q8 on CPU WASM for fast synthesis
      dtype: hasWebGpu ? "fp32" : "q8",
      device,
      progress_callback: (info: any) => {
        if (typeof info?.progress === "number") {
          onProgress?.(
            Math.min(99, Math.round(info.progress)),
            info.file ? `Loading ${info.file}` : "Downloading voice model…",
          );
        }
      },
    });
    ttsInstance = tts;
    onProgress?.(100, "Voice Coach ready");
    return tts;
  })().catch((err) => {
    ttsLoadPromise = null;
    throw err;
  });
  return ttsLoadPromise;
}

export function isKokoroReady(): boolean {
  return !!ttsInstance;
}

export function stopCoachSpeech(): void {
  speechSeq += 1;
  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
}

function playBlob(blob: Blob, mySeq: number): Promise<void> {
  if (mySeq !== speechSeq) return Promise.resolve();
  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    activeObjectUrl = url;
    const audio = new Audio(url);
    activeAudio = audio;
    const done = () => {
      if (activeAudio === audio) activeAudio = null;
      if (activeObjectUrl === url) {
        URL.revokeObjectURL(url);
        activeObjectUrl = null;
      }
      resolve();
    };
    audio.onended = done;
    audio.onerror = done;
    void audio.play().catch(done);
  });
}

let voiceManifest: Record<string, string> | null = null;
let manifestFetched = false;
async function checkManifestOverride(reactionKey?: string): Promise<string | null> {
  if (!reactionKey) return null;
  if (!manifestFetched) {
    manifestFetched = true;
    try {
      const res = await fetch("/voice/manifest.json");
      if (res.ok) voiceManifest = (await res.json()) as Record<string, string>;
    } catch {
      voiceManifest = null;
    }
  }
  return voiceManifest?.[reactionKey] ?? null;
}

/** Speak a coach line via Kokoro-82M (cached forever in IndexedDB, cancels stale calls). */
export async function speakCoachText(
  text: string,
  opts: { voiceId?: string; reactionKey?: string; speed?: number; onProgress?: TtsProgressCb } = {},
): Promise<boolean> {
  const voiceId = opts.voiceId ?? "af_heart";
  const speed = opts.speed ?? 1.03;
  stopCoachSpeech();
  const mySeq = speechSeq;

  const overrideUrl = await checkManifestOverride(opts.reactionKey);
  if (mySeq !== speechSeq) return false;
  if (overrideUrl) {
    return new Promise((resolve) => {
      const audio = new Audio(overrideUrl);
      activeAudio = audio;
      const done = (ok: boolean) => {
        if (activeAudio === audio) activeAudio = null;
        resolve(ok);
      };
      audio.onended = () => done(true);
      audio.onerror = () => done(false);
      void audio.play().catch(() => done(false));
    });
  }

  const spoken = sanitizeChessTextForSpeech(text);
  if (!spoken) return false;
  const cacheKey = `${voiceId}|s${speed}|${spoken}`;
  const cached = await getCachedClip(cacheKey);
  if (mySeq !== speechSeq) return false;
  if (cached) {
    await playBlob(cached, mySeq);
    return true;
  }

  const tts = await ensureKokoroLoaded(opts.onProgress);
  if (mySeq !== speechSeq) return false;
  const audio = await tts.generate(spoken, { voice: voiceId, speed });
  if (mySeq !== speechSeq) return false;
  const blob: Blob =
    typeof audio?.toBlob === "function"
      ? audio.toBlob()
      : new Blob([audio.audio], { type: "audio/wav" });
  void putCachedClip(cacheKey, blob);
  await playBlob(blob, mySeq);
  return true;
}
