#!/usr/bin/env node
// Synthesises the Dragon Egg Awakening sound effects from scratch (noise,
// oscillators, filters), so every sound is original. One-shots are encoded
// to AAC (.m4a, via macOS afconvert); loops stay WAV for gapless looping.
//
//   node scripts/dragon-egg/synth-audio.mjs

import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'HunterX_Assets/dragon_egg/audio');
fs.mkdirSync(OUT, { recursive: true });

let seed = 1337;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const white = () => rand() * 2 - 1;
const lpCoef = (fc, sr) => 1 - Math.exp((-2 * Math.PI * fc) / sr);

function normalize(buf, peak = 0.85) {
  let m = 0;
  for (const v of buf) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < buf.length; i++) buf[i] = (buf[i] / m) * peak;
  return buf;
}

function fadeEdges(buf, sr, inS = 0.005, outS = 0.05) {
  const a = Math.floor(inS * sr);
  const b = Math.floor(outS * sr);
  for (let i = 0; i < a; i++) buf[i] *= i / a;
  for (let i = 0; i < b; i++) buf[buf.length - 1 - i] *= i / b;
  return buf;
}

/** Makes a seamless loop by crossfading the tail into the head. */
function loopify(buf, sr, xf = 1) {
  const n = Math.floor(xf * sr);
  const out = buf.slice(0, buf.length - n);
  for (let i = 0; i < n; i++) {
    const k = i / n;
    out[i] = out[i] * Math.sqrt(k) + buf[buf.length - n + i] * Math.sqrt(1 - k);
  }
  return out;
}

function writeWav(file, buf, sr) {
  const data = Buffer.alloc(buf.length * 2);
  for (let i = 0; i < buf.length; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, buf[i])) * 32767), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sr, 24);
  h.writeUInt32LE(sr * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, data]));
}

function emit(name, buf, sr, loop = false) {
  const wav = path.join(OUT, `${name}.wav`);
  writeWav(wav, buf, sr);
  if (loop) {
    console.log(`  ${name}.wav`);
    return;
  }
  const m4a = path.join(OUT, `${name}.m4a`);
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '96000', wav, m4a]);
  fs.unlinkSync(wav);
  console.log(`  ${name}.m4a`);
}

const SR = 44100;

// Distant thunder: a crack, then rolling low rumble swells.
{
  const n = SR * 4.5;
  const b = new Float32Array(n);
  let brown = 0, lp1 = 0, lp2 = 0, hp = 0;
  const swells = [0.12, 0.55, 1.2, 2.1, 2.9].map((t, i) => ({ t, a: [1, 0.8, 0.6, 0.45, 0.3][i], w: 0.25 + i * 0.15 }));
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const w = white();
    brown = (brown + w * 0.02) * 0.998;
    lp1 += lpCoef(140, SR) * (brown - lp1);
    lp2 += lpCoef(500, SR) * (w - lp2);
    hp += lpCoef(2500, SR) * (w - hp);
    let env = 0;
    for (const s of swells) env += s.a * Math.exp(-(((t - s.t) / s.w) ** 2));
    const crack = (w - hp) * Math.exp(-t * 30) * 0.6;
    b[i] = lp1 * 9 * env + lp2 * 0.35 * env * Math.exp(-t * 0.8) + crack * 0.4;
  }
  emit('distant_thunder', fadeEdges(normalize(b, 0.8), SR, 0.002, 0.6), SR);
}

// Atmospheric rumble loop.
{
  const sr = 22050;
  const n = sr * 7;
  const b = new Float32Array(n);
  let brown = 0, lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    brown = (brown + white() * 0.02) * 0.997;
    lp += lpCoef(90, sr) * (brown - lp);
    const drone = Math.sin(2 * Math.PI * 41 * t) * 0.25 + Math.sin(2 * Math.PI * 61.5 * t) * 0.12;
    b[i] = lp * 6 * (0.8 + 0.2 * Math.sin(t * 0.9)) + drone * (0.6 + 0.4 * Math.sin(t * 2 * Math.PI / 7));
  }
  emit('ambient_rumble_loop', normalize(loopify(normalize(b), sr), 0.6), sr, true);
}

// Meteor descent whoosh: rising band of noise + fire crackle.
{
  const n = SR * 2.2;
  const b = new Float32Array(n);
  let lo = 0, hi = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const k = t / 2.2;
    const w = white();
    lo += lpCoef(250 + 2600 * k * k, SR) * (w - lo);
    hi += lpCoef(80 + 400 * k, SR) * (w - hi);
    const band = lo - hi;
    const crackle = rand() < 0.004 + k * 0.02 ? white() * 0.8 : 0;
    b[i] = (band * 2.5 + crackle) * (0.08 + k ** 2.2) * (k > 0.97 ? (1 - k) / 0.03 : 1);
  }
  emit('meteor_whoosh', fadeEdges(normalize(b), SR, 0.05, 0.02), SR);
}

// Impact explosion: sub boom, noise blast, debris.
{
  const n = SR * 3.5;
  const b = new Float32Array(n);
  let ph = 0, lp = 0, hp = 0;
  const debris = Array.from({ length: 40 }, () => ({ t: 0.15 + rand() * 1.6, a: 0.2 + rand() * 0.5 }));
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = 28 + 70 * Math.exp(-t * 4);
    ph += (2 * Math.PI * f) / SR;
    const w = white();
    lp += lpCoef(900, SR) * (w - lp);
    hp += lpCoef(3000, SR) * (w - hp);
    let d = 0;
    for (const x of debris) {
      const dt = t - x.t;
      if (dt >= 0 && dt < 0.03) d += (w - hp) * x.a * Math.exp(-dt * 200);
    }
    const boom = Math.tanh(Math.sin(ph) * 2.2) * Math.exp(-t * 2.0);
    b[i] = boom * 1.0 + lp * 1.6 * Math.exp(-t * 5) + (w - hp) * Math.exp(-t * 40) * 0.8 + d * Math.exp(-t * 1.2);
  }
  emit('impact_explosion', fadeEdges(normalize(b, 0.9), SR, 0.001, 0.4), SR);
}

// Magical energy activation: detuned shimmering partials with echo.
{
  const n = SR * 1.8;
  const b = new Float32Array(n);
  const partials = [392, 587, 784, 1175, 1568];
  const phs = partials.map(() => 0);
  let hp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let s = 0;
    partials.forEach((f, j) => {
      phs[j] += (2 * Math.PI * f * (1 + 0.35 * Math.min(t * 3, 1)) * (1 + 0.004 * Math.sin(t * 30 + j))) / SR;
      s += Math.sin(phs[j]) / (j + 1);
    });
    const w = white();
    hp += lpCoef(5000, SR) * (w - hp);
    const env = Math.min(1, t / 0.02) * Math.exp(-t * 3.2);
    b[i] = s * env + (w - hp) * 0.15 * Math.exp(-t * 6);
  }
  const d = Math.floor(0.11 * SR);
  for (let i = d; i < n; i++) b[i] += b[i - d] * 0.35;
  emit('energy_activation', fadeEdges(normalize(b, 0.7), SR, 0.002, 0.3), SR);
}

// Deep heartbeat: lub-dub.
{
  const n = SR * 0.9;
  const b = new Float32Array(n);
  const thump = (t, f0) => {
    if (t < 0) return 0;
    const f = f0 * (0.65 + 0.35 * Math.exp(-t * 25));
    return Math.tanh(Math.sin(2 * Math.PI * f * t) * 2.5) * Math.exp(-t * 16) * Math.min(1, t / 0.004);
  };
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    b[i] = thump(t, 58) + 0.7 * thump(t - 0.26, 50);
  }
  emit('heartbeat', fadeEdges(normalize(b, 0.9), SR, 0.001, 0.1), SR);
}

// Crackling embers loop.
{
  const sr = 22050;
  const n = sr * 7;
  const b = new Float32Array(n);
  let lp = 0, burst = 0, hp = 0;
  for (let i = 0; i < n; i++) {
    const w = white();
    if (rand() < 28 / sr) burst = 0.4 + rand() * 0.6;
    burst *= 0.993;
    hp += lpCoef(1500, sr) * (w - hp);
    lp += lpCoef(3500, sr) * (w - lp);
    b[i] = (w - hp) * burst * 0.8 + lp * 0.04;
  }
  emit('ember_crackle_loop', normalize(loopify(normalize(b), sr), 0.5), sr, true);
}

// Charging hum: rising harmonic drone.
{
  const n = SR * 2.6;
  const b = new Float32Array(n);
  let ph = 0, lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const k = t / 2.6;
    ph += (2 * Math.PI * (70 + 90 * k * k)) / SR;
    let s = 0;
    for (let h = 1; h <= 6; h++) s += Math.sin(ph * h + h) / h;
    lp += lpCoef(400 + 2500 * k, SR) * (white() - lp);
    b[i] = (s * 0.6 + lp * 0.5) * (0.15 + 0.85 * k) * (1 + 0.15 * Math.sin(t * 40 * (1 + k * 2)));
  }
  emit('energy_charge', fadeEdges(normalize(b, 0.7), SR, 0.08, 0.05), SR);
}


// ===========================================================================
// Stage 2 — Shadow Hatchling: shell fractures and an original creature voice.
// Voices use a source-filter model: a jittery glottal pulse train (with a
// subharmonic + amplitude "growl" roughness) through moving formant
// resonators, plus breath noise. Nothing is sampled from anywhere.
// ===========================================================================

function biquadBP() {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x, f0, q, sr) => {
    const w = (2 * Math.PI * Math.min(f0, sr * 0.45)) / sr;
    const al = Math.sin(w) / (2 * q);
    const a0 = 1 + al;
    const y = (al * x - al * x2 + 2 * Math.cos(w) * y1 - (1 - al) * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

/** Creature voice: f0(t), formants(t) → samples. */
function voice(dur, { f0, formants, rough = 0.5, sub = 0.3, breath = 0.2, env }) {
  const n = Math.floor(SR * dur);
  const b = new Float32Array(n);
  const res = formants(0).map(() => biquadBP());
  let ph = 0;
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const k = t / dur;
    const f = f0(k) * (1 + 0.012 * white() + 0.02 * Math.sin(t * 2 * Math.PI * 5.5));
    ph += f / SR;
    const saw = 2 * (ph % 1) - 1;
    const pulse = (ph % 1) < 0.35 ? 1 : -0.4;
    const subh = Math.sin(Math.PI * ph);
    let src = saw * 0.5 + pulse * 0.5 + subh * sub;
    src *= 1 + rough * Math.sin(2 * Math.PI * 31 * t + 2 * white() * rough);
    lp += lpCoef(6000, SR) * (white() - lp);
    src += lp * breath * 3;
    let y = 0;
    const fm = formants(k);
    for (let r = 0; r < fm.length; r++) y += res[r](src, fm[r][0], fm[r][1], SR) * fm[r][2];
    b[i] = Math.tanh(y * 2.2) * env(k, t);
  }
  return b;
}

const ad = (a, d) => (k, t) => Math.min(1, t / a) * Math.pow(1 - k, d);

// Small stone-like shell cracks.
{
  const n = SR * 0.5;
  const b = new Float32Array(n);
  const bp = biquadBP();
  let thud = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const w = white();
    const click = (t < 0.004 ? 1 : 0) + (Math.abs(t - 0.032) < 0.003 ? 0.6 : 0);
    const ring = bp(w, 3200, 6, SR) * Math.exp(-t * 45) * 2.5;
    thud += lpCoef(160, SR) * (w - thud);
    b[i] = click * w + ring + thud * Math.exp(-t * 30) * 6;
  }
  emit('shell_crack_small', fadeEdges(normalize(b, 0.8), SR, 0.0005, 0.1), SR);
}

// Heavy final fracture with crumbling debris.
{
  const n = SR * 1.7;
  const b = new Float32Array(n);
  const bp = biquadBP();
  let lp = 0, ph = 0;
  const cracks = [0, 0.04, 0.09, 0.13, 0.21];
  const debris = Array.from({ length: 60 }, () => ({ t: 0.2 + rand() * 1.1, a: 0.1 + rand() * 0.4 }));
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const w = white();
    let c = 0;
    for (const ct of cracks) {
      const a = t - ct;
      if (a >= 0 && a < 0.12) c += (a < 0.003 ? w : 0) + bp(w, 2600, 4, SR) * Math.exp(-a * 35);
    }
    let d = 0;
    for (const x of debris) {
      const a = t - x.t;
      if (a >= 0 && a < 0.02) d += w * x.a * Math.exp(-a * 250);
    }
    ph += (2 * Math.PI * (55 + 40 * Math.exp(-t * 6))) / SR;
    lp += lpCoef(700, SR) * (w - lp);
    b[i] = c * 1.2 + d * Math.exp(-t * 1.5) + Math.sin(ph) * Math.exp(-t * 4) * 0.9 + lp * Math.exp(-t * 7) * 1.2;
  }
  emit('shell_break_heavy', fadeEdges(normalize(b, 0.9), SR, 0.0005, 0.3), SR);
}

// Emergence growl: low, rough, rising curiosity at the end.
emit('dragon_growl_emerge', fadeEdges(normalize(voice(1.5, {
  f0: (k) => 92 - 14 * k + 30 * Math.max(0, k - 0.7),
  formants: (k) => [[420 + 80 * k, 5, 1], [980, 6, 0.6], [2400, 8, 0.25]],
  rough: 0.65, sub: 0.45, breath: 0.25,
  env: (k, t) => Math.min(1, t / 0.15) * Math.pow(1 - k, 0.8),
}), 0.85), SR, 0.02, 0.15), SR);

// Expressive short vocalisation: a young dragon's first call.
emit('dragon_vocal', fadeEdges(normalize(voice(0.95, {
  f0: (k) => 175 + 170 * Math.sin(Math.PI * Math.min(1, k * 1.4)) - 40 * k,
  formants: (k) => [[650 + 250 * Math.sin(Math.PI * k), 4, 1], [1500 + 400 * k, 6, 0.7], [2900, 8, 0.35]],
  rough: 0.35, sub: 0.2, breath: 0.2,
  env: ad(0.04, 1.2),
}), 0.85), SR, 0.01, 0.1), SR);

// Idle growl: quiet, low, short.
emit('dragon_growl_idle', fadeEdges(normalize(voice(1.1, {
  f0: (k) => 84 - 8 * k,
  formants: () => [[380, 5, 1], [900, 6, 0.5], [2200, 8, 0.2]],
  rough: 0.7, sub: 0.5, breath: 0.3,
  env: (k, t) => Math.min(1, t / 0.2) * Math.pow(1 - k, 1.1),
}), 0.7), SR, 0.03, 0.15), SR);

// Chirp: quick, bright, upward.
emit('dragon_chirp', fadeEdges(normalize(voice(0.36, {
  f0: (k) => 520 + 420 * Math.sin(Math.PI * Math.min(1, k * 1.2)),
  formants: () => [[1800, 4, 1], [3200, 6, 0.5]],
  rough: 0.08, sub: 0.05, breath: 0.08,
  env: ad(0.015, 1.5),
}), 0.7), SR, 0.005, 0.05), SR);

// Snort: two nasal bursts.
{
  const n = Math.floor(SR * 0.6);
  const b = new Float32Array(n);
  const bp = biquadBP();
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let e = 0;
    for (const st of [0, 0.17]) {
      const a = t - st;
      if (a >= 0 && a < 0.14) e += Math.min(1, a / 0.01) * Math.exp(-a * 22) * (1 + 0.5 * Math.sin(a * 2 * Math.PI * 45));
    }
    b[i] = bp(white(), 850, 1.8, SR) * e * 3;
  }
  emit('dragon_snort', fadeEdges(normalize(b, 0.6), SR, 0.002, 0.05), SR);
}

// Breath: soft inhale, short pause, slightly louder exhale with a growl undertone.
{
  const n = Math.floor(SR * 3.2);
  const b = new Float32Array(n);
  const bpI = biquadBP();
  const bpE = biquadBP();
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const inh = t < 1.3 ? Math.sin((Math.PI * t) / 1.3) : 0;
    const ex = t > 1.5 && t < 3.1 ? Math.sin((Math.PI * (t - 1.5)) / 1.6) : 0;
    const w = white();
    const rumble = Math.sin(2 * Math.PI * 58 * t) * (1 + 0.6 * Math.sin(2 * Math.PI * 27 * t));
    b[i] = bpI(w, 1300, 1.2, SR) * inh * 0.6 + bpE(w, 650, 1.0, SR) * ex * 0.9 + rumble * ex * 0.12;
  }
  emit('dragon_breath', fadeEdges(normalize(b, 0.5), SR, 0.05, 0.1), SR);
}

// Wing unfold: leathery flutter and a soft push of air.
{
  const n = Math.floor(SR * 1.1);
  const b = new Float32Array(n);
  let lp = 0, lo = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const k = t / 1.1;
    const w = white();
    lp += lpCoef(1100, SR) * (w - lp);
    lo += lpCoef(220, SR) * (w - lo);
    const flutter = 0.55 + 0.45 * Math.sin(2 * Math.PI * (14 - 6 * k) * t);
    const env = Math.min(1, t / 0.12) * Math.pow(1 - k, 1.4);
    b[i] = lp * flutter * env * 1.6 + lo * env * 2.5;
  }
  emit('wing_unfold', fadeEdges(normalize(b, 0.7), SR, 0.01, 0.1), SR);
}

console.log(`✓ audio written to ${OUT}`);
