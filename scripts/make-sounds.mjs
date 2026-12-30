// Synthesizes the chess sound set (original, license-free) into public/sounds/*.wav
// Usage: node scripts/make-sounds.mjs
import fs from "node:fs";
import path from "node:path";

const SR = 44100;
const OUT = path.resolve(process.cwd(), "public/sounds");
fs.mkdirSync(OUT, { recursive: true });

function buffer(seconds) {
  return new Float32Array(Math.floor(SR * seconds));
}

// One-pole low-pass
function lowpass(input, cutoff) {
  const out = new Float32Array(input.length);
  const dt = 1 / SR;
  const rc = 1 / (2 * Math.PI * cutoff);
  const a = dt / (rc + dt);
  let prev = 0;
  for (let i = 0; i < input.length; i++) {
    prev = prev + a * (input[i] - prev);
    out[i] = prev;
  }
  return out;
}

function highpass(input, cutoff) {
  const lp = lowpass(input, cutoff);
  const out = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) out[i] = input[i] - lp[i];
  return out;
}

// Deterministic noise so sounds are reproducible
let seed = 1337;
function noise() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 0xffffffff) * 2 - 1;
}

// A single "wooden click": filtered noise transient + damped sine body
function woodClick(
  dst,
  startSec,
  { freq = 190, gain = 0.9, decay = 38, clickGain = 0.55, clickDecay = 420, pitchDrop = 0.35 } = {},
) {
  const start = Math.floor(startSec * SR);
  const n = Math.floor(SR * 0.14);
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) raw[i] = noise();
  const body = lowpass(raw, 1400);
  const air = highpass(raw, 2400);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = Math.exp(-t * decay);
    const click = Math.exp(-t * clickDecay);
    const f = freq * (1 + pitchDrop * Math.exp(-t * 90));
    phase += (2 * Math.PI * f) / SR;
    const s = Math.sin(phase) * env * gain + body[i] * env * 1.6 + air[i] * click * clickGain;
    if (start + i < dst.length) dst[start + i] += s;
  }
}

function tone(
  dst,
  startSec,
  durSec,
  freq,
  gain = 0.3,
  { decay = 5, harmonic = 0.25, glideTo = null } = {},
) {
  const start = Math.floor(startSec * SR);
  const n = Math.floor(SR * durSec);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const p = t / durSec;
    const f = glideTo ? freq + (glideTo - freq) * Math.min(1, p) : freq;
    phase += (2 * Math.PI * f) / SR;
    const attack = Math.min(1, t / 0.006);
    const env = attack * Math.exp(-t * decay) * Math.min(1, (durSec - t) / 0.02);
    const s = (Math.sin(phase) + harmonic * Math.sin(phase * 2)) * env * gain;
    if (start + i < dst.length) dst[start + i] += s;
  }
}

function normalize(buf, peak = 0.86) {
  let max = 0;
  for (const v of buf) max = Math.max(max, Math.abs(v));
  if (max < 1e-6) return buf;
  const k = peak / max;
  for (let i = 0; i < buf.length; i++) buf[i] *= k;
  return buf;
}

function fadeOut(buf, ms = 12) {
  const n = Math.min(buf.length, Math.floor((SR * ms) / 1000));
  for (let i = 0; i < n; i++) buf[buf.length - 1 - i] *= i / n;
  return buf;
}

function writeWav(name, buf) {
  normalize(buf);
  fadeOut(buf);
  const data = Buffer.alloc(buf.length * 2);
  for (let i = 0; i < buf.length; i++) {
    const s = Math.max(-1, Math.min(1, buf[i]));
    data.writeInt16LE(Math.round(s * 32767), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SR, 24);
  header.writeUInt32LE(SR * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  fs.writeFileSync(path.join(OUT, name + ".wav"), Buffer.concat([header, data]));
}

// ---- move: soft wooden tock
{
  const b = buffer(0.2);
  woodClick(b, 0, { freq: 260, gain: 0.55, decay: 44, clickGain: 0.32, clickDecay: 300 });
  woodClick(b, 0.004, { freq: 520, gain: 0.16, decay: 70, clickGain: 0.2, clickDecay: 380 });
  writeWav("move", b);
}

// ---- capture: louder, lower double knock
{
  const b = buffer(0.32);
  woodClick(b, 0, { freq: 150, gain: 0.95, decay: 30, clickGain: 0.55, clickDecay: 240 });
  woodClick(b, 0.055, { freq: 110, gain: 0.7, decay: 26, clickGain: 0.35, clickDecay: 200 });
  writeWav("capture", b);
}

// ---- castle: two quick knocks
{
  const b = buffer(0.3);
  woodClick(b, 0, { freq: 230, gain: 0.55, decay: 44, clickGain: 0.3, clickDecay: 300 });
  woodClick(b, 0.085, { freq: 200, gain: 0.55, decay: 42, clickGain: 0.3, clickDecay: 300 });
  writeWav("castle", b);
}

// ---- check: move + alert ping
{
  const b = buffer(0.42);
  woodClick(b, 0, { freq: 250, gain: 0.5, decay: 44, clickGain: 0.28, clickDecay: 300 });
  tone(b, 0.05, 0.34, 987.77, 0.22, { decay: 9, harmonic: 0.15 });
  tone(b, 0.05, 0.34, 1318.5, 0.08, { decay: 12, harmonic: 0.1 });
  writeWav("check", b);
}

// ---- promote: rising chime
{
  const b = buffer(0.55);
  tone(b, 0, 0.3, 523.25, 0.26, { decay: 8 });
  tone(b, 0.09, 0.3, 659.25, 0.24, { decay: 8 });
  tone(b, 0.18, 0.36, 783.99, 0.26, { decay: 7 });
  woodClick(b, 0, { freq: 240, gain: 0.35, decay: 46, clickGain: 0.2, clickDecay: 300 });
  writeWav("promote", b);
}

// ---- end: warm low cadence
{
  const b = buffer(1.1);
  tone(b, 0, 1.0, 261.63, 0.22, { decay: 3.2, harmonic: 0.35 });
  tone(b, 0.02, 1.0, 329.63, 0.16, { decay: 3.0, harmonic: 0.3 });
  tone(b, 0.04, 1.0, 392.0, 0.16, { decay: 2.8, harmonic: 0.25 });
  writeWav("end", b);
}

// ---- illegal: dull muted thud
{
  const b = buffer(0.16);
  tone(b, 0, 0.13, 150, 0.3, { decay: 22, harmonic: 0.6, glideTo: 110 });
  woodClick(b, 0, { freq: 120, gain: 0.3, decay: 55, clickGain: 0.1, clickDecay: 250 });
  writeWav("illegal", b);
}

// ---- notify / start: soft bright bell
{
  const b = buffer(0.6);
  tone(b, 0, 0.5, 783.99, 0.24, { decay: 7 });
  tone(b, 0.07, 0.5, 1174.66, 0.16, { decay: 8 });
  writeWav("start", b);
}

// ---- brilliant: sparkling rising arpeggio + wood click
{
  const b = buffer(0.75);
  woodClick(b, 0, { freq: 270, gain: 0.42, decay: 42, clickGain: 0.25, clickDecay: 320 });
  tone(b, 0, 0.45, 587.33, 0.22, { decay: 7, harmonic: 0.2 });
  tone(b, 0.06, 0.45, 880.0, 0.24, { decay: 6.5, harmonic: 0.18 });
  tone(b, 0.12, 0.52, 1174.66, 0.26, { decay: 5.5, harmonic: 0.15 });
  tone(b, 0.18, 0.55, 1760.0, 0.14, { decay: 6.5, harmonic: 0.1 });
  writeWav("brilliant", b);
}

console.log("sounds written to", OUT);
