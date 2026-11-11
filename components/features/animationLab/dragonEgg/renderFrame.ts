// Draws one frame of the Dragon Egg Awakening scene. A pure worklet: every
// visual is a function of scene time + interaction state, so the idle loop has
// no seams and pausing simply stops calling it. Runs on the UI thread inside a
// Skia picture in the app, and unchanged in Node for headless previews.

import type {
  SkCanvas,
  SkImage,
  SkPath,
  SkRect,
  SkRuntimeEffect,
  Skia as SkiaValue,
} from '@shopify/react-native-skia';

import { RGB, SK, TIMELINE, type QualityPreset } from './constants';
import { EggState } from './eggStateMachine';
import {
  clamp01,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  easeOutExpo,
  fract,
  hash,
  heartbeat,
  mix,
  noise1,
  progress,
  smoothstep,
} from './math';
import { flushBatch, newBatch, pushSprite, radialGlow, rgba, strokeEllipse } from './drawUtils';
import { drawHatch } from './hatchling';
import { SPRITE } from './sprites';

type SkiaApi = typeof SkiaValue;

export interface SceneResources {
  Skia: SkiaApi;
  env: SkRuntimeEffect;
  egg: SkRuntimeEffect;
  trail: SkRuntimeEffect;
  /** Shadow Hatchling skin for wing bones (Stage 2). */
  skin: SkRuntimeEffect;
  /** Shadow Hatchling 3D character (Stage 2). */
  dragon: SkRuntimeEffect;
  atlas: SkImage;
  /** Source rects of the atlas cells, indexed by SPRITE.*. */
  cells: SkRect[];
  runes: { outer: SkPath; star: SkPath; inner: SkPath; orbit: SkPath };
  preset: QualityPreset;
}

export interface FrameInput {
  w: number;
  h: number;
  /** Scene time in seconds. */
  t: number;
  state: number;
  stateSince: number;
  /** Long-press charge 0..1. */
  charge: number;
  /** Start times of recent tap pulses (ring buffer, -99 = unused). */
  taps: number[];
  /** Start time of the last charged release burst. */
  burstT: number;
  /** Start time of the last dev-triggered shockwave. */
  waveT: number;
  /** Integrated rune rotation, radians. */
  runeAngle: number;
  glow: number;
  density: number;
  particles: boolean;
  smoke: boolean;
  reducedMotion: boolean;
  /** 1 = Void Egg (Stage 1), 2 = Shadow Hatchling (Stage 2). */
  stage: number;
  /** Stage 2 hatch clock; < 0 while the egg is still waiting. */
  hatchT: number;
}

export interface SceneLayout {
  horizon: number;
  platX: number;
  platY: number;
  platR: number;
  squash: number;
  eggW: number;
  eggH: number;
  eggX: number;
  eggY: number;
  vortexX: number;
  vortexY: number;
  /** Where the egg enters the sky (off the top edge, clear of the moon). */
  spawnX: number;
  spawnY: number;
}

/** Responsive layout: the egg and platform scale with the smaller usable dimension. */
export function computeLayout(w: number, h: number): SceneLayout {
  'worklet';
  const eggH = Math.min(w * 0.5, h * 0.36);
  const platY = h * 0.75;
  const platR = Math.min(w * 0.47, h * 0.4, eggH * 1.35);
  return {
    horizon: h * 0.53,
    platX: w * 0.5,
    platY,
    platR,
    squash: 0.3,
    eggW: eggH * 0.78,
    eggH,
    eggX: w * 0.5,
    eggY: platY - eggH * 0.47,
    vortexX: w * 0.66,
    vortexY: h * 0.13,
    spawnX: w * 0.3,
    spawnY: h * 0.02,
  };
}

export interface EggPose {
  x: number;
  y: number;
  scale: number;
  tilt: number;
  visible: boolean;
}

/** Egg position during the meteor descent; at rest after impact. */
export function eggPose(t: number, L: SceneLayout): EggPose {
  'worklet';
  if (t < TIMELINE.descentStart - 0.05) {
    return { x: L.spawnX, y: L.spawnY, scale: 0.3, tilt: -0.4, visible: false };
  }
  const p = progress(t, TIMELINE.descentStart, TIMELINE.impact);
  const e = Math.pow(p, 1.6);
  // Gentle arc from high in the sky (clear of the moon) down to the platform.
  const cx = mix(L.spawnX, L.eggX, 0.35) - L.eggW * 0.3;
  const cy = mix(L.spawnY, L.eggY, 0.5);
  const u = 1 - e;
  const x = u * u * L.spawnX + 2 * u * e * cx + e * e * L.eggX;
  const y = u * u * L.spawnY + 2 * u * e * cy + e * e * L.eggY;
  return { x, y, scale: mix(0.3, 1, Math.pow(p, 1.3)), tilt: mix(-0.4, 0, easeOutCubic(p)), visible: true };
}

const STRIKES = [
  { t: 0.55, x: 0.18, s: 0.55 },
  { t: 1.3, x: 0.8, s: 0.8 },
  { t: 1.72, x: 0.38, s: 1.0 },
  { t: 3.15, x: 0.12, s: 0.6 },
];

/** Latest lightning strike active at time t (cinematic + sparse ambient strikes). */
export function activeStrike(t: number) {
  'worklet';
  let best = { t: -99, x: 0, s: 0, seed: 0 };
  for (let i = 0; i < STRIKES.length; i++) {
    const s = STRIKES[i];
    if (t >= s.t && t - s.t < 0.5 && s.t > best.t) best = { t: s.t, x: s.x, s: s.s, seed: i + 1 };
  }
  if (t > 5) {
    const period = 4.3;
    for (let k = 0; k < 2; k++) {
      const slot = Math.floor(t / period) - k;
      if (hash(slot * 3.1) < 0.55) {
        const st = slot * period + hash(slot * 7.7) * 2.5;
        if (t >= st && t - st < 0.5 && st > best.t) {
          best = { t: st, x: 0.08 + hash(slot * 1.3) * 0.84, s: 0.35 + hash(slot * 5.3) * 0.4, seed: 100 + slot };
        }
      }
    }
  }
  return best;
}

/** Camera push-in and pan (shake excluded). Shared by drawing and hit testing. */
export function cameraAt(t: number, w: number, h: number, reducedMotion: boolean) {
  'worklet';
  const pan = 1 - easeInOutCubic(progress(t, 0, 5));
  return {
    zoom: mix(1, 1.06, easeInOutCubic(progress(t, 0, 9))),
    offY: h * 0.2 * pan * (reducedMotion ? 0.3 : 1),
    focalX: w * 0.5,
    focalY: h * 0.55,
  };
}

/** True when a touch at (x, y) lands on the resting egg (with a generous margin). */
export function hitTestEgg(x: number, y: number, t: number, w: number, h: number, reducedMotion: boolean) {
  'worklet';
  const L = computeLayout(w, h);
  const cam = cameraAt(t, w, h, reducedMotion);
  const ex = cam.focalX + (L.eggX - cam.focalX) * cam.zoom;
  const ey = cam.focalY + cam.offY + (L.eggY - cam.focalY) * cam.zoom;
  const dx = (x - ex) / (L.eggW * 0.5 * cam.zoom * 1.35);
  const dy = (y - ey) / (L.eggH * 0.5 * cam.zoom * 1.25);
  return dx * dx + dy * dy <= 1;
}

function strikeEnvelope(age: number) {
  'worklet';
  if (age < 0 || age > 0.5) return 0;
  const flicker = age < 0.06 ? 1 : age < 0.11 ? 0.25 : age < 0.17 ? 0.85 : 1;
  return Math.exp(-age * 7.5) * flicker;
}

/** Midpoint-displaced lightning polyline, deterministic per seed. */
function boltPath(res: SceneResources, x0: number, y0: number, x1: number, y1: number, seed: number, rough: number) {
  'worklet';
  const pts: number[] = [x0, y0, x1, y1];
  let disp = rough;
  for (let level = 0; level < 5; level++) {
    const next: number[] = [];
    for (let i = 0; i < pts.length - 2; i += 2) {
      const ax = pts[i];
      const ay = pts[i + 1];
      const bx = pts[i + 2];
      const by = pts[i + 3];
      const mx = (ax + bx) * 0.5 + (hash(seed * 13.1 + level * 7.3 + i) - 0.5) * disp;
      const my = (ay + by) * 0.5 + (hash(seed * 5.7 + level * 3.1 + i) - 0.5) * disp * 0.3;
      next.push(ax, ay, mx, my);
    }
    next.push(pts[pts.length - 2], pts[pts.length - 1]);
    for (let i = 0; i < next.length; i++) pts[i] = next[i];
    pts.length = next.length;
    disp *= 0.52;
  }
  const path = res.Skia.Path.Make();
  path.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) path.lineTo(pts[i], pts[i + 1]);
  // Two short branches.
  for (let b = 0; b < 2; b++) {
    const idx = (8 + b * 10) * 2;
    if (idx + 1 >= pts.length) break;
    const bx = pts[idx];
    const by = pts[idx + 1];
    const dir = hash(seed * 9.1 + b) < 0.5 ? -1 : 1;
    const len = (y1 - y0) * (0.18 + hash(seed + b * 2.2) * 0.15);
    path.moveTo(bx, by);
    let cx = bx;
    let cy = by;
    for (let s = 1; s <= 6; s++) {
      cx += dir * len * 0.12 + (hash(seed * 3.3 + b * 11 + s) - 0.5) * len * 0.12;
      cy += len / 6;
      path.lineTo(cx, cy);
    }
  }
  return path;
}

function drawRuneLayer(
  canvas: SkCanvas,
  res: SceneResources,
  path: SkPath,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angle: number,
  color: readonly number[],
  glowColor: readonly number[],
  alpha: number,
  width: number,
  glowPasses: number,
  clip: SkPath | null
) {
  'worklet';
  if (alpha <= 0.003) return;
  const S = res.Skia;
  canvas.save();
  canvas.translate(cx, cy);
  canvas.scale(rx, ry);
  if (clip) canvas.clipPath(clip, SK.ClipIntersect as never, true);
  canvas.rotate((angle * 180) / Math.PI, 0, 0);
  const unit = 1 / rx;
  for (let g = glowPasses; g >= 1; g--) {
    const paint = S.Paint();
    paint.setStyle(SK.StyleStroke as never);
    paint.setStrokeWidth(width * unit * (1 + g * 1.6));
    paint.setStrokeCap(SK.CapRound as never);
    paint.setBlendMode(SK.BlendPlus as never);
    paint.setColor(rgba(glowColor[0], glowColor[1], glowColor[2], alpha * 0.32 / g));
    paint.setMaskFilter(S.MaskFilter.MakeBlur(SK.BlurNormal as never, unit * 3.5 * g * g, true));
    canvas.drawPath(path, paint);
  }
  const core = S.Paint();
  core.setStyle(SK.StyleStroke as never);
  core.setStrokeWidth(width * unit);
  core.setStrokeCap(SK.CapRound as never);
  core.setStrokeJoin(SK.JoinRound as never);
  core.setAntiAlias(true);
  core.setBlendMode(SK.BlendPlus as never);
  core.setColor(rgba(color[0], color[1], color[2], alpha));
  canvas.drawPath(path, core);
  canvas.restore();
}

function drawEgg(
  canvas: SkCanvas,
  res: SceneResources,
  L: SceneLayout,
  x: number,
  y: number,
  scale: number,
  sx: number,
  sy: number,
  tilt: number,
  t: number,
  u: { crack: number; heat: number; magic: number; spin: number; flash: number; ground: number },
  alpha: number
) {
  'worklet';
  const S = res.Skia;
  const paint = S.Paint();
  paint.setShader(
    res.egg.makeShader([L.eggW, L.eggH, t, u.crack, u.heat, u.magic, u.spin, u.flash, u.ground, 0, 0])
  );
  if (alpha < 1) paint.setAlphaf(alpha);
  canvas.save();
  canvas.translate(x, y);
  canvas.rotate((tilt * 180) / Math.PI, 0, 0);
  canvas.scale(scale * sx, scale * sy);
  canvas.translate(-L.eggW * 0.5, -L.eggH * 0.5);
  canvas.drawRect(S.XYWHRect(0, 0, L.eggW, L.eggH), paint);
  canvas.restore();
}

export function drawScene(canvas: SkCanvas, res: SceneResources, f: FrameInput) {
  'worklet';
  const S = res.Skia;
  const P = res.preset;
  const { w, h, t } = f;
  const L = computeLayout(w, h);
  const glow = f.glow;
  const rm = f.reducedMotion;
  const dens = f.particles ? f.density : 0;

  // ---- Timeline-derived intensities ----
  const impactAge = t - TIMELINE.impact;
  const landed = impactAge >= 0;
  const aw = easeInOutCubic(progress(t, TIMELINE.awakenStart, TIMELINE.awakenEnd));
  const hb = heartbeat(t, TIMELINE.heartbeatPeriod) * (0.25 + 0.75 * aw) * smoothstep(5.6, 7, t);
  const awakeAmt = smoothstep(4.6, 7.2, t);

  let tapPulse = 0;
  let tapFlash = 0;
  for (let i = 0; i < f.taps.length; i++) {
    const a = t - f.taps[i];
    if (a >= 0 && a < 1.6) {
      tapPulse += Math.exp(-a * 4.5);
      tapFlash += Math.exp(-a * 14);
    }
  }
  const burstAge = t - f.burstT;
  const burst = burstAge >= 0 && burstAge < 3 ? Math.exp(-burstAge * 1.6) : 0;
  const waveAge = t - f.waveT;
  const fullyAwake = f.state === EggState.FullyAwakened ? Math.exp(-(t - f.stateSince) * 1.3) : 0;
  const charge = f.charge;

  let heat: number;
  let crack: number;
  if (!landed) {
    heat = t >= TIMELINE.descentStart ? 1.25 : 0;
    crack = 0.62;
  } else if (t < TIMELINE.awakenStart) {
    heat = mix(1.25, 0.14, easeOutCubic(progress(t, TIMELINE.impact, 5.6)));
    crack = mix(0.62, 0.42, progress(t, TIMELINE.impact, 5.6));
  } else {
    heat = mix(0.14, 0.8, aw);
    crack = mix(0.42, 1.0, aw);
  }
  heat += hb * 0.42 * aw + charge * 1.0 + tapPulse * 0.75 + burst * 0.9 + fullyAwake * 0.6;
  crack = Math.min(1.25, crack + charge * 0.2 + fullyAwake * 0.1);
  heat *= glow;
  const magic = (mix(0.15, 0.7, aw) + charge * 0.7 + tapPulse * 0.3 + burst * 0.5) * glow;
  const impactFlash = landed ? Math.exp(-impactAge * 5.5) : 0;
  const eggFlash = impactFlash * 0.8 + tapFlash * 0.5 + burst * 0.4;

  // ---- Lightning ----
  const strike = activeStrike(t);
  const strikeAge = t - strike.t;
  const strikeE = strikeEnvelope(strikeAge) * strike.s * (rm ? 0.4 : 1);
  const strikeX = strike.x * w;
  const strikeY = L.horizon - h * (0.3 + hash(strike.seed) * 0.12);

  // ---- Camera ----
  const cam = cameraAt(t, w, h, rm);
  const zoom = cam.zoom;
  let shakeA = 0;
  if (!rm) {
    if (landed) shakeA += 16 * Math.exp(-impactAge * 4.2);
    if (burstAge >= 0) shakeA += 7 * Math.exp(-burstAge * 5);
    if (waveAge >= 0) shakeA += 9 * Math.exp(-waveAge * 5);
    shakeA += charge * 1.5;
  }
  const shx = noise1(t * 38) * shakeA;
  const shy = noise1(t * 41 + 9) * shakeA * 0.8;
  const focalX = cam.focalX;
  const focalY = cam.focalY;

  canvas.save();
  canvas.translate(focalX + shx, focalY + shy + cam.offY);
  canvas.scale(zoom, zoom);
  canvas.translate(-focalX, -focalY);

  // ---- Environment ----
  const reveal = 0.05 + 0.95 * easeInOutCubic(progress(t, 0, 2.4));
  let vortexAmt = 0.3 + 0.7 * smoothstep(0.3, 1.9, t);
  vortexAmt = mix(vortexAmt, 0.45, smoothstep(2.4, 4, t));
  const eggGlow = (landed ? heat * 0.55 + impactFlash * 1.5 : 0) * 1;
  // The rune platform never exists before impact: it grows out from beneath
  // the landed egg (RUNE_REVEAL), overshoots slightly and settles.
  const revK = progress(t, TIMELINE.runeRevealStart, TIMELINE.runeRevealEnd);
  const runeScale = revK > 0 ? easeOutBack(revK) : 0;
  const runeAlpha = smoothstep(0, 0.35, revK);
  const runeGlow = runeAlpha * (0.55 + 0.45 * hb + charge * 0.8 + tapPulse * 0.4 + burst) * glow;
  const pad = 40;
  {
    const paint = S.Paint();
    paint.setShader(
      res.env.makeShader([
        w, h, 0, 0, t, reveal, L.horizon, L.platX, L.platY, L.platR, L.squash,
        strikeX, strikeY, strikeE + impactFlash * 0.6,
        L.vortexX, L.vortexY, vortexAmt * glow,
        eggGlow, runeGlow, landed ? 1 : 0, landed ? Math.exp(-impactAge * 0.8) : 0, magic, 0, runeScale,
      ])
    );
    canvas.drawRect(S.XYWHRect(-pad, -pad, w + pad * 2, h + pad * 2), paint);
  }

  // Lightning bolt (above the mountains only).
  if (strikeE > 0.02) {
    const clip = S.Path.Make();
    clip.addRect(S.XYWHRect(-pad, -pad, w + pad * 2, L.horizon - h * 0.04 + pad));
    canvas.save();
    canvas.clipPath(clip, SK.ClipIntersect as never, true);
    const bolt = boltPath(res, strikeX + (hash(strike.seed * 2.1) - 0.5) * w * 0.2, -h * 0.05, strikeX, strikeY, strike.seed, w * 0.22);
    const gp = S.Paint();
    gp.setStyle(SK.StyleStroke as never);
    gp.setBlendMode(SK.BlendPlus as never);
    gp.setStrokeWidth(6);
    gp.setColor(rgba(0.45, 0.5, 1.0, strikeE * 0.55));
    gp.setMaskFilter(S.MaskFilter.MakeBlur(SK.BlurNormal as never, 7, true));
    canvas.drawPath(bolt, gp);
    const cp = S.Paint();
    cp.setStyle(SK.StyleStroke as never);
    cp.setBlendMode(SK.BlendPlus as never);
    cp.setStrokeWidth(1.4);
    cp.setAntiAlias(true);
    cp.setColor(rgba(0.85, 0.9, 1.0, strikeE));
    canvas.drawPath(bolt, cp);
    canvas.restore();
  }

  // ---- Back particles ----
  const backAdd = newBatch();
  const backNorm = newBatch();
  const frontAdd = newBatch();
  const frontNorm = newBatch();

  // Ambient smoke rising around the platform.
  const smokeAmt = f.smoke ? awakeAmt : 0;
  const nSmoke = Math.round(P.smoke * Math.max(0.5, dens));
  if (smokeAmt > 0) {
    for (let i = 0; i < nSmoke; i++) {
      const life = 5 + hash(i * 4.4) * 3;
      const ph = fract(t / life + hash(i * 9.2));
      const x = L.platX + (hash(i * 6.6) - 0.5) * L.platR * 1.4 + Math.sin(t * 0.3 + i) * 12 + ph * 20;
      const y = L.platY + L.platR * L.squash * (hash(i * 3.9) - 0.6) - ph * h * 0.38;
      const sz = L.eggH * (0.45 + ph * 0.9) * (0.8 + hash(i * 8.1) * 0.5);
      const a = Math.sin(Math.PI * ph) * 0.16 * smokeAmt;
      const lit = (1 - ph) * clamp01(heat * 0.5);
      const b = i % 2 === 0 ? backNorm : frontNorm;
      pushSprite(res, b, SPRITE.smoke, x, y, sz, t * 0.1 * (hash(i) - 0.5) + i, mix(RGB.smoke[0], 0.4, lit), mix(RGB.smoke[1], 0.15, lit), mix(RGB.smoke[2], 0.06, lit), i % 2 === 0 ? a : a * 0.55);
    }
  }

  // Impact dust cloud.
  if (landed && impactAge < 4.2) {
    const n = Math.round(P.dust * 0.45 * Math.max(0.5, dens));
    for (let i = 0; i < n; i++) {
      const a = impactAge - hash(i * 1.9) * 0.15;
      const life = 1.9 + hash(i * 2.3) * 1.8;
      if (a < 0 || a > life) continue;
      const k = a / life;
      const ang = hash(i * 3.7) * Math.PI * 2;
      const dist = L.platR * (0.2 + 1.25 * hash(i * 4.1)) * easeOutExpo(k);
      const dx = Math.cos(ang);
      const dy = Math.sin(ang) * L.squash;
      const x = L.platX + dx * dist;
      const y = L.platY + dy * dist - L.eggH * 0.55 * hash(i * 5.3) * easeOutCubic(k);
      const sz = L.eggH * (0.3 + 0.8 * k) * (0.7 + 0.6 * hash(i * 6.1));
      const al = 0.5 * Math.pow(1 - k, 1.5) * smoothstep(0, 0.06, a);
      const warm = Math.exp(-a * 2.5) * 0.6;
      const b = dy < 0 ? backNorm : frontNorm;
      pushSprite(res, b, SPRITE.smoke, x, y, sz, ang + a * 0.4, mix(RGB.dust[0], 0.55, warm), mix(RGB.dust[1], 0.25, warm), mix(RGB.dust[2], 0.08, warm), al);
    }
  }

  // Volcanic dust: a few tiny amber motes drifting slowly upward through the
  // scene, mostly faint, with an occasional brighter ember. Clear space is kept
  // around the egg and the moon.
  const pose = eggPose(t, L);
  const nDust = Math.round(P.embers * 0.16 * dens);
  for (let i = 0; i < nDust; i++) {
    const life = 16 + hash(i * 1.7) * 12;
    const ph = fract(t / life + hash(i * 3.3));
    const x = (hash(i * 5.1) * 1.1 - 0.05) * w + Math.sin(t * (0.12 + hash(i * 2.2) * 0.1) + i * 1.7) * w * 0.03;
    const y = h * (0.35 + hash(i * 2.9) * 0.65) - ph * h * 0.3;
    const ex = (x - L.eggX) / (L.eggW * 0.95);
    const ey = (y - L.eggY) / (L.eggH * 0.75);
    let clear = smoothstep(1.0, 1.8, Math.sqrt(ex * ex + ey * ey));
    const dm = Math.hypot(x - L.vortexX, y - L.vortexY) / (w * 0.12);
    clear *= smoothstep(0.6, 1.4, dm);
    const bright = hash(i * 7.7) > 0.87;
    const twinkle = 0.5 + 0.5 * Math.sin(t * (0.5 + hash(i * 4.2) * 0.8) + i * 2.3);
    const al = Math.sin(Math.PI * ph) * (0.35 + 0.65 * twinkle) * clear * reveal * (bright ? 0.8 : 0.42);
    const sz = bright ? 9 + hash(i * 6.1) * 3 : 4.5 + hash(i * 6.1) * 3;
    pushSprite(res, bright ? frontAdd : backAdd, SPRITE.glow, x, y, sz, 0, 1, 0.5 + hash(i * 8.3) * 0.14, 0.14, al);
  }

  flushBatch(canvas, res, backNorm, false);
  flushBatch(canvas, res, backAdd, true);

  // ---- Rune circle on the platform (after impact only) ----
  if (runeScale > 0) {
    const rx = L.platR * 0.97 * runeScale;
    const ry = rx * L.squash;
    const ra = f.runeAngle;
    const ga = runeGlow;
    drawRuneLayer(canvas, res, res.runes.outer, L.platX, L.platY, rx, ry, ra * 0.35, RGB.orange, RGB.purple, ga * 0.85, 1.6, P.runeGlow, null);
    drawRuneLayer(canvas, res, res.runes.star, L.platX, L.platY, rx, ry, -ra * 0.6, [0.75, 0.55, 1.0], RGB.purple, ga * 0.7, 1.3, P.runeGlow, null);
    drawRuneLayer(canvas, res, res.runes.inner, L.platX, L.platY, rx, ry, ra, RGB.hot, RGB.orange, ga * 0.75, 1.3, Math.max(1, P.runeGlow - 1), null);
    if (revK < 1) {
      // Activation: a bright orange edge with a violet fringe leads the circle
      // outward, and a soft pulse rises from beneath the egg.
      const fade = (1 - revK) * glow;
      strokeEllipse(canvas, res, L.platX, L.platY, rx, ry, mix(5, 1.5, revK), RGB.orange, fade * 0.85, 4);
      strokeEllipse(canvas, res, L.platX, L.platY, rx, ry, mix(1.6, 0.6, revK), RGB.hot, fade * 0.8, 0);
      strokeEllipse(canvas, res, L.platX, L.platY, rx * 1.04, ry * 1.04, mix(4, 1, revK), RGB.purple, fade * 0.45, 5);
      radialGlow(canvas, res, L.platX, L.platY, L.platR * 0.7, 1, L.squash, RGB.orange, Math.exp(-revK * 5) * 0.55 * glow, [0, 0.4, 1], [0.6, 0.2, 0]);
    } else if (P.runeGlow >= 3) {
      // Ultra: a bright sweep travelling around the outer ring.
      const sweep = S.Path.Make();
      const sa = ((t * 70) % 360) - 90;
      sweep.moveTo(0, 0);
      sweep.arcToOval(S.XYWHRect(-1.3, -1.3, 2.6, 2.6), sa, 46, false);
      sweep.close();
      drawRuneLayer(canvas, res, res.runes.outer, L.platX, L.platY, rx, ry, ra * 0.35, RGB.hot, RGB.orange, ga * 0.6, 2, 1, sweep);
    }
  }

  // Ground light pool under the egg, then contact shadow.
  if (landed) {
    radialGlow(canvas, res, L.platX, L.platY, L.platR * 0.8, 1, L.squash, RGB.orange, clamp01(heat * 0.35 + impactFlash), [0, 0.45, 1], [0.5, 0.18, 0]);
    const sh = S.Paint();
    sh.setShader(
      S.Shader.MakeRadialGradient({ x: 0, y: 0 }, L.eggW * 0.62, [rgba(0, 0, 0, 0.9), rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0)], [0, 0.45, 1], SK.TileClamp as never)
    );
    canvas.save();
    canvas.translate(L.eggX, L.eggY + L.eggH * 0.47);
    canvas.scale(1, 0.3);
    canvas.drawCircle(0, 0, L.eggW * 0.62, sh);
    canvas.restore();
  }

  // ---- Shockwaves ----
  const ring = (age: number, dur: number, maxR: number, power: number, sphere: boolean) => {
    if (age < 0 || age > dur) return;
    const k = age / dur;
    const rr = L.platR * (0.12 + maxR * easeOutCubic(k));
    const fade = Math.pow(1 - k, 2) * power * glow;
    strokeEllipse(canvas, res, L.platX, L.platY, rr, rr * L.squash, mix(10, 1.5, k), RGB.orange, fade, 6);
    strokeEllipse(canvas, res, L.platX, L.platY, rr, rr * L.squash, mix(3, 0.8, k), RGB.hot, fade, 0);
    const r2 = rr * 0.82;
    strokeEllipse(canvas, res, L.platX, L.platY, r2, r2 * L.squash, mix(5, 1, k), RGB.purple, fade * 0.35, 5);
    if (sphere) {
      const sr = L.eggH * (0.5 + maxR * 0.9 * easeOutCubic(k));
      strokeEllipse(canvas, res, L.eggX, L.eggY, sr * 0.82, sr, mix(2.5, 0.6, k), [1.0, 0.75, 0.5], fade * 0.35, 2);
    }
  };
  if (landed) ring(impactAge, 1.3, 2.2, 0.6, false);
  ring(waveAge, 1.3, 2.4, 0.9, false);
  ring(burstAge, 1.4, 2.6, 0.9, true);
  for (let i = 0; i < f.taps.length; i++) ring(t - f.taps[i], 0.9, 1.1, 0.55, true);

  // ---- The egg ----
  const hatching = f.stage === 2 && f.hatchT >= 0;
  if (hatching) {
    // Stage 2: the same egg (same shader, uniforms and size) cracks open and
    // the Shadow Hatchling emerges, on the same rune platform.
    drawHatch(canvas, res, L, w, h, {
      ht: f.hatchT,
      t,
      glow,
      density: f.density,
      reducedMotion: rm,
      egg: { crack, heat, magic, flash: eggFlash, ground: clamp01(heat * 0.6) },
    });
  } else if (pose.visible) {
    const falling = !landed;
    const eggU = { crack, heat, magic, spin: falling ? t * 0.22 : 0.44, flash: eggFlash, ground: landed ? clamp01(heat * 0.6) : 0.1 };

    // Back glow / aura.
    const k = clamp01(heat * 0.18 * glow + eggFlash * 0.45);
    radialGlow(canvas, res, pose.x, pose.y, L.eggH * 1.1 * pose.scale, 1, 1, RGB.orange, k, [0, 0.3, 1], [0.55, 0.2, 0]);

    if (falling) {
      // Meteor trail behind the egg, oriented along the velocity.
      const prev = eggPose(t - 0.04, L);
      const vx = pose.x - prev.x;
      const vy = pose.y - prev.y;
      const ang = Math.atan2(-vy, -vx) - Math.PI / 2;
      const tw = L.eggW * 1.3 * pose.scale;
      const tl = L.eggH * 2.8 * pose.scale * (0.6 + 0.4 * progress(t, 2, 3));
      const tp = S.Paint();
      tp.setBlendMode(SK.BlendPlus as never);
      tp.setShader(res.trail.makeShader([tw, tl, t, clamp01(progress(t, 1.95, 2.3)) * 0.7 * glow]));
      canvas.save();
      canvas.translate(pose.x, pose.y);
      canvas.rotate((ang * 180) / Math.PI, 0, 0);
      canvas.translate(-tw / 2, -L.eggH * 0.2 * pose.scale);
      canvas.drawRect(S.XYWHRect(0, 0, tw, tl), tp);
      canvas.restore();
      // Motion-blur ghosts.
      for (let g = P.ghosts; g >= 1; g--) {
        const gp = eggPose(t - g * 0.03, L);
        drawEgg(canvas, res, L, gp.x, gp.y, gp.scale, 1, 1, gp.tilt, t, eggU, 0.32 / g);
      }
    }

    // Impact squash, tap punch, charge vibration.
    let sx = 1;
    let sy = 1;
    if (landed && impactAge < 0.8) {
      const b = Math.exp(-impactAge * 8) * Math.cos(impactAge * 26);
      sx += 0.07 * b;
      sy -= 0.1 * b;
    }
    let punch = 0;
    for (let i = 0; i < f.taps.length; i++) {
      const a = t - f.taps[i];
      if (a >= 0 && a < 0.6) punch += Math.sin(a * 32) * Math.exp(-a * 9) * 0.045;
    }
    if (burstAge >= 0 && burstAge < 0.8) punch += Math.sin(burstAge * 26) * Math.exp(-burstAge * 6) * 0.07;
    const breathe = landed ? 0.006 * hb : 0;
    const swell = 1 + punch + breathe + charge * 0.035;
    const jx = rm ? 0 : noise1(t * 70) * charge * 3.2;
    const jy = rm ? 0 : noise1(t * 63 + 4) * charge * 2.4;
    drawEgg(canvas, res, L, pose.x + jx, pose.y + jy, pose.scale * swell, sx, sy, pose.tilt, t, eggU, 1);

    // Energy arcs crawling over the shell while charging.
    if (charge > 0.15 && !rm) {
      const seedBase = Math.floor(t * 14);
      for (let a = 0; a < 3; a++) {
        const sd = seedBase * 3 + a;
        const a0 = hash(sd * 1.7) * Math.PI * 2;
        const a1 = a0 + (hash(sd * 2.9) - 0.5) * 1.6;
        const r0 = 0.5 + hash(sd * 4.1) * 0.12;
        const x0 = pose.x + Math.cos(a0) * L.eggW * r0;
        const y0 = pose.y + Math.sin(a0) * L.eggH * r0;
        const x1 = pose.x + Math.cos(a1) * L.eggW * (r0 + 0.08);
        const y1 = pose.y + Math.sin(a1) * L.eggH * (r0 + 0.08);
        const arc = boltPath(res, x0, y0, x1, y1, sd, L.eggW * 0.12);
        const ap = S.Paint();
        ap.setStyle(SK.StyleStroke as never);
        ap.setBlendMode(SK.BlendPlus as never);
        ap.setStrokeWidth(1.2);
        ap.setAntiAlias(true);
        ap.setColor(rgba(1.0, 0.72, 0.42, charge * 0.85));
        canvas.drawPath(arc, ap);
      }
    }

  }

  // ---- Front particles ----
  // Meteor trail sparks.
  if (t > 2 && t < TIMELINE.impact + 0.2 && dens > 0) {
    const n = Math.round(P.sparks * 0.15 * dens);
    for (let i = 0; i < n; i++) {
      const age = fract(t * 2.4 + hash(i * 1.3)) * 0.42;
      const te = t - age;
      if (te < 2 || te > TIMELINE.impact) continue;
      const pe = eggPose(te, L);
      const pp = eggPose(te - 0.03, L);
      const ang = Math.atan2(pe.y - pp.y, pe.x - pp.x);
      const spread = (hash(i * 2.2) - 0.5) * L.eggW * 0.9 * pe.scale;
      const drift = age * (40 + hash(i * 4.2) * 80);
      const x = pe.x + Math.cos(ang + Math.PI / 2) * spread - Math.cos(ang) * drift * 0.4;
      const y = pe.y + Math.sin(ang + Math.PI / 2) * spread - Math.sin(ang) * drift * 0.4 + age * age * 60;
      const al = (1 - age / 0.42) * 0.75;
      pushSprite(res, frontAdd, SPRITE.streak, x, y, 9 + hash(i * 8.1) * 6, ang, 1, 0.55, 0.15, al);
    }
  }

  // Impact sparks and rock debris.
  if (landed && impactAge < 2) {
    const ns = Math.round(P.sparks * 0.35 * Math.max(0.4, dens));
    for (let i = 0; i < ns; i++) {
      const life = 0.45 + hash(i * 1.9) * 0.7;
      if (impactAge > life) continue;
      const k = impactAge / life;
      const ang = -Math.PI * (0.05 + hash(i * 2.4) * 0.9);
      const sp = (0.6 + hash(i * 3.1) * 1.2) * h * 0.9;
      const vx = Math.cos(ang) * sp * 1.4;
      const vy = Math.sin(ang) * sp;
      const x = L.eggX + vx * impactAge;
      const y = L.platY - L.eggH * 0.1 + vy * impactAge + 0.5 * h * 2.4 * impactAge * impactAge;
      const dir = Math.atan2(vy + h * 2.4 * impactAge, vx);
      pushSprite(res, frontAdd, SPRITE.streak, x, y, 18 + hash(i * 5.5) * 16, dir, 1, mix(0.85, 0.4, k), mix(0.5, 0.05, k), (1 - k) * 0.95);
    }
    const nr = Math.round(P.rocks * 0.5 * Math.max(0.5, dens));
    for (let i = 0; i < nr; i++) {
      const ang = -Math.PI * (0.12 + hash(i * 3.3) * 0.76);
      const sp = (0.35 + hash(i * 4.7) * 0.7) * h * 0.85;
      const vx = Math.cos(ang) * sp * 1.3;
      const vy = Math.sin(ang) * sp;
      const g = h * 2.8;
      const tLand = (-2 * vy) / g;
      const a = Math.min(impactAge, tLand);
      const x = L.eggX + vx * a;
      const y = L.platY - L.eggH * 0.05 + vy * a + 0.5 * g * a * a;
      const fade = impactAge > tLand ? Math.max(0, 1 - (impactAge - tLand) * 2.5) : 1;
      const rot = hash(i * 5.9) * 6 + a * (hash(i * 6.1) - 0.5) * 22;
      const sz = 5 + hash(i * 7.1) * 9;
      pushSprite(res, frontNorm, SPRITE.shard, x, y, sz, rot, RGB.rock[0], RGB.rock[1], RGB.rock[2], fade);
    }
  }

  // Charge: motes pulled into the shell.
  if (charge > 0.01 && dens > 0) {
    const n = Math.round(P.motes * 0.3 * dens);
    for (let i = 0; i < n; i++) {
      const ph = fract(t * 1.5 + hash(i * 1.7));
      const ang = hash(i * 2.6) * Math.PI * 2;
      const r = mix(1.5, 0.5, ph * ph);
      const x = L.eggX + Math.cos(ang) * L.eggW * r;
      const y = L.eggY + Math.sin(ang) * L.eggH * r * 0.85;
      pushSprite(res, frontAdd, SPRITE.streak, x, y, 10 + ph * 6, ang, 1, 0.5 + hash(i * 3.8) * 0.2, 0.12, Math.sin(Math.PI * ph) * charge * 0.85);
    }
  }

  // Tap and release bursts.
  const emitBurst = (age: number, count: number, reach: number, seed: number) => {
    if (age < 0 || age > 1.3 || count <= 0) return;
    for (let i = 0; i < count; i++) {
      const life = 0.6 + hash(seed + i * 1.3) * 0.6;
      if (age > life) continue;
      const k = age / life;
      const ang = hash(seed + i * 2.9) * Math.PI * 2;
      const r0x = Math.cos(ang) * L.eggW * 0.47;
      const r0y = Math.sin(ang) * L.eggH * 0.5;
      const dist = reach * (0.5 + hash(seed + i * 3.7)) * easeOutCubic(k);
      const x = L.eggX + r0x + Math.cos(ang) * dist;
      const y = L.eggY + r0y + Math.sin(ang) * dist + k * k * 30;
      const cell = hash(seed + i * 5.1) > 0.4 ? SPRITE.streak : SPRITE.glow;
      pushSprite(res, frontAdd, cell, x, y, cell === SPRITE.streak ? 14 : 7, ang, 1, mix(0.78, 0.42, k), 0.12, (1 - k) * 0.9);
    }
  };
  const nb = Math.round(P.burst * 0.35 * Math.max(0.4, dens));
  for (let i = 0; i < f.taps.length; i++) emitBurst(t - f.taps[i], nb, L.eggH * 0.5, f.taps[i] * 17.3 + i);
  emitBurst(burstAge, nb * 2, L.eggH * 1.1, f.burstT * 11.1);

  flushBatch(canvas, res, frontNorm, false);
  flushBatch(canvas, res, frontAdd, true);

  // ---- Flashes ----
  const flash = (impactFlash * 0.9 + burst * 0.35 * Math.exp(-burstAge * 4) + tapFlash * 0.12) * (rm ? 0.35 : 1);
  if (flash > 0.005) {
    radialGlow(canvas, res, L.eggX, L.platY - L.eggH * 0.2, Math.max(w, h) * 0.9, 1, 1, [1, 0.72, 0.45], flash, [0, 0.25, 1], [0.9, 0.35, 0]);
    // Anamorphic streak.
    radialGlow(canvas, res, L.eggX, L.platY - L.eggH * 0.15, w * 0.9, 1, 0.025, [1, 0.6, 0.3], flash * 1.2, [0, 0.4, 1], [1, 0.4, 0]);
    radialGlow(canvas, res, L.eggX, L.platY - L.eggH * 0.15, w * 0.7, 1, 0.01, RGB.blue, flash, [0, 0.5, 1], [0.8, 0.3, 0]);
  }
  canvas.restore();

  // ---- Screen-space grading ----
  const lb = h * 0.055 * (1 - easeInOutCubic(progress(t, 9, 10.6)));
  if (lb > 0.5) {
    const bp = S.Paint();
    bp.setColor(rgba(0, 0, 0, 1));
    canvas.drawRect(S.XYWHRect(0, 0, w, lb), bp);
    canvas.drawRect(S.XYWHRect(0, h - lb, w, lb), bp);
  }
}
