// Stage 2 — Shadow Hatchling: the hatching cinematic and the living idle.
//
// The dragon is a real-time 3D character driven by a skeletal rig built in
// code. The skeleton (spine, 6-bone neck, head + jaw, two wings, four IK legs,
// 12-bone tail) is solved every frame; its bones become ~56 capsules and
// spheres that a GPU shader ray-casts with film-style lighting
// (buildDragonShader). Wing membranes, back spikes, teeth and nostrils are
// drawn as layered vector parts around it.
//
// Every bone angle is a pure function of the hatch clock, so the sequence is
// deterministic, and the idle (slow periodic motions in continuous time)
// loops forever with no seam and no drift.
//
// Units: "dragon units" (DU), x right (the dragon faces right), y down, z
// toward the viewer, origin on the ground under the body.
//
// The shell is the exact Stage 1 egg shader drawn through clip paths. Every
// piece burns away into embers — nothing of the egg remains in the idle.

import type { SkCanvas, SkPath } from '@shopify/react-native-skia';

import { RGB, SK } from './constants';
import { flushBatch, newBatch, pushSprite, radialGlow, rgba } from './drawUtils';
import { HATCH } from './hatchStateMachine';
import { clamp01, easeInOutCubic, easeOutBack, hash, mix, noise1, progress, smoothstep } from './math';
import type { SceneLayout, SceneResources } from './renderFrame';
import { SPRITE } from './sprites';

const MAX_CAPS = 64;

// ---------------------------------------------------------------------------
// Pose library
// ---------------------------------------------------------------------------

interface WingPose {
  hum: number;
  fore: number;
  f1: number;
  f2: number;
  f3: number;
}

interface Pose {
  crouch: number;
  pitch: number;
  neck: number;
  neckBend: number;
  head: number;
  /** Head turn toward the camera (radians). */
  yaw: number;
  jaw: number;
  tail: number;
  tailCurl: number;
  wn: WingPose;
  wf: WingPose;
}

const FOLDED_TIGHT: WingPose = { hum: -2.75, fore: -1.0, f1: 2.45, f2: 2.62, f3: 2.8 };
const FOLDED_REST: WingPose = { hum: -2.6, fore: -1.15, f1: 2.2, f2: 2.55, f3: 2.85 };
const SPREAD_NEAR: WingPose = { hum: -2.0, fore: -0.75, f1: -1.45, f2: -2.2, f3: -2.75 };
const SPREAD_FAR: WingPose = { hum: -2.2, fore: -1.0, f1: -1.7, f2: -2.4, f3: -2.92 };

const CURLED: Pose = { crouch: 1, pitch: 0.18, neck: -1.25, neckBend: 0.34, head: 1.25, yaw: 0.1, jaw: 0, tail: 1.9, tailCurl: -0.42, wn: FOLDED_TIGHT, wf: FOLDED_TIGHT };
const EMERGE: Pose = { crouch: 0.9, pitch: 0.05, neck: -1.45, neckBend: 0.05, head: 0.25, yaw: 0.4, jaw: 0, tail: 2.0, tailCurl: -0.38, wn: FOLDED_TIGHT, wf: FOLDED_TIGHT };
const CLIMB: Pose = { crouch: 0.45, pitch: -0.14, neck: -1.15, neckBend: 0.12, head: 0.2, yaw: 0.35, jaw: 0, tail: 2.85, tailCurl: -0.06, wn: FOLDED_TIGHT, wf: FOLDED_TIGHT };
const STAND: Pose = { crouch: 0.2, pitch: -0.08, neck: -1.22, neckBend: 0.1, head: 0.1, yaw: 0.5, jaw: 0, tail: 2.9, tailCurl: -0.09, wn: FOLDED_REST, wf: FOLDED_REST };
const PROUD: Pose = { crouch: 0.22, pitch: -0.13, neck: -1.38, neckBend: 0.07, head: -0.12, yaw: 0.42, jaw: 0.12, tail: 2.95, tailCurl: -0.13, wn: SPREAD_NEAR, wf: SPREAD_FAR };
const IDLE: Pose = {
  crouch: 0.18,
  pitch: -0.09,
  neck: -1.2,
  neckBend: 0.1,
  head: 0.13,
  yaw: 0.5,
  jaw: 0,
  tail: 2.9,
  tailCurl: -0.08,
  wn: { hum: -2.55, fore: -1.1, f1: 2.15, f2: 2.5, f3: 2.8 },
  wf: { hum: -2.5, fore: -1.15, f1: 2.25, f2: 2.6, f3: 2.9 },
};

function lerpWing(a: WingPose, b: WingPose, k: number): WingPose {
  'worklet';
  return { hum: mix(a.hum, b.hum, k), fore: mix(a.fore, b.fore, k), f1: mix(a.f1, b.f1, k), f2: mix(a.f2, b.f2, k), f3: mix(a.f3, b.f3, k) };
}

function lerpPose(a: Pose, b: Pose, k: number): Pose {
  'worklet';
  return {
    crouch: mix(a.crouch, b.crouch, k),
    pitch: mix(a.pitch, b.pitch, k),
    neck: mix(a.neck, b.neck, k),
    neckBend: mix(a.neckBend, b.neckBend, k),
    head: mix(a.head, b.head, k),
    yaw: mix(a.yaw, b.yaw, k),
    jaw: mix(a.jaw, b.jaw, k),
    tail: mix(a.tail, b.tail, k),
    tailCurl: mix(a.tailCurl, b.tailCurl, k),
    wn: lerpWing(a.wn, b.wn, k),
    wf: lerpWing(a.wf, b.wf, k),
  };
}

const IDLE_FEET = [17, 0, 21.5, -3.5, -13, 0, -8.5, -3.5];
const TUCKED_FEET = [9, -3, 11, -5, -7, -1, -4, -3];

// ---------------------------------------------------------------------------
// Living idle layer + voice schedule (shared by the jaw and the sound cues)
// ---------------------------------------------------------------------------

function bump(x: number, rise: number, hold: number, fall: number) {
  'worklet';
  return smoothstep(0, rise, x) * (1 - smoothstep(rise + hold, rise + hold + fall, x));
}

/** Idle vocalisations: [period, offset, spread, probability gate, seed]. */
const VOICES = {
  growl: [16.3, 4, 7, 0.35, 1.7],
  chirp: [23.7, 6, 10, 0.5, 2.9],
  snort: [19.1, 3, 9, 0.45, 4.3],
} as const;

export type IdleVoice = keyof typeof VOICES;

function voiceStart(v: readonly number[], slot: number) {
  'worklet';
  if (hash(slot * v[4] + 0.37) < v[3]) return -1;
  return slot * v[0] + v[1] + hash(slot * v[4] * 3.1 + 1.9) * v[2];
}

/** The idle vocalisation starting in (t0, t1], if any — used for sound cues. */
export function idleVoiceCue(t0: number, t1: number): IdleVoice | null {
  'worklet';
  const kinds: IdleVoice[] = ['growl', 'chirp', 'snort'];
  for (let k = 0; k < kinds.length; k++) {
    const v = VOICES[kinds[k]];
    for (let j = 0; j < 2; j++) {
      const st = voiceStart(v, Math.floor(t1 / v[0]) - j);
      if (st > t0 && st <= t1 && st >= HATCH.cleanupEnd) return kinds[k];
    }
  }
  return null;
}

function voiceBump(t: number, v: readonly number[], rise: number, hold: number, fall: number) {
  'worklet';
  let b = 0;
  for (let j = 0; j < 2; j++) {
    const st = voiceStart(v, Math.floor(t / v[0]) - j);
    if (st >= HATCH.cleanupEnd) b = Math.max(b, bump(t - st, rise, hold, fall));
  }
  return b;
}

export interface IdleLife {
  breath: number;
  belly: number;
  blink: number;
  tilt: number;
  flex: number;
  sway: number;
  claw: number;
  growl: number;
  chirp: number;
  snort: number;
}

export function idleLife(t: number): IdleLife {
  'worklet';
  const breathPeriod = 3.6;
  const breath = 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / breathPeriod);
  const belly = 0.5 - 0.5 * Math.cos((2 * Math.PI * (t - 0.3)) / breathPeriod);

  let blink = 0;
  for (let k = 0; k < 2; k++) {
    const slot = Math.floor(t / 4.7) - k;
    const start = slot * 4.7 + hash(slot * 1.31) * 2.6;
    const a = t - start;
    if (a >= 0 && a < 0.2) blink = Math.max(blink, Math.sin((Math.PI * a) / 0.2));
    if (hash(slot * 7.7) > 0.7) {
      const b = a - 0.32;
      if (b >= 0 && b < 0.2) blink = Math.max(blink, Math.sin((Math.PI * b) / 0.2));
    }
  }

  let tilt = 0;
  for (let k = 0; k < 2; k++) {
    const slot = Math.floor(t / 8.3) - k;
    if (hash(slot * 3.17) > 0.3) {
      const a = t - (slot * 8.3 + 1.5 + hash(slot * 5.3) * 3.5);
      tilt += bump(a, 0.7, 1.1, 0.9) * (hash(slot * 9.1) > 0.5 ? 1 : -0.6);
    }
  }

  let flex = 0;
  for (let k = 0; k < 2; k++) {
    const slot = Math.floor(t / 10.9) - k;
    if (hash(slot * 2.71) > 0.25) {
      const a = t - (slot * 10.9 + 2 + hash(slot * 4.4) * 5);
      flex += bump(a, 0.6, 0.35, 0.9);
    }
  }

  let claw = 0;
  {
    const slot = Math.floor(t / 6.1);
    const a = t - (slot * 6.1 + hash(slot * 8.8) * 3);
    if (hash(slot * 6.6) > 0.5) claw = bump(a, 0.25, 0.3, 0.4);
  }

  return {
    breath,
    belly,
    blink,
    tilt,
    flex,
    sway: Math.sin((2 * Math.PI * t) / 9.7),
    claw,
    growl: voiceBump(t, VOICES.growl, 0.25, 0.7, 0.4),
    chirp: voiceBump(t, VOICES.chirp, 0.11, 0.12, 0.22),
    snort: voiceBump(t, VOICES.snort, 0.09, 0.1, 0.22),
  };
}

// ---------------------------------------------------------------------------
// Choreography
// ---------------------------------------------------------------------------

interface Staging {
  pose: Pose;
  ox: number;
  oy: number;
  feet: number[];
  eyeOpen: number;
  /** Hatch vocalisations (jaw opens with the sound). */
  vocal: number;
  life: number;
  visible: boolean;
  inside: boolean;
  gripping: boolean;
}

function stepFoot(from0: number, from1: number, to0: number, to1: number, k: number, lift: number) {
  'worklet';
  const e = easeInOutCubic(clamp01(k));
  return [mix(from0, to0, e), mix(from1, to1, e) - Math.sin(Math.PI * clamp01(k)) * lift];
}

function staging(ht: number, rimDU: number, frontDU: number): Staging {
  'worklet';
  let pose = CURLED;
  pose = lerpPose(pose, EMERGE, easeInOutCubic(progress(ht, 4.45, 5.3)));
  pose = lerpPose(pose, CLIMB, easeInOutCubic(progress(ht, 5.5, 6.5)));
  pose = lerpPose(pose, STAND, easeInOutCubic(progress(ht, 6.5, 7.2)));
  pose = lerpPose(pose, PROUD, easeOutBack(progress(ht, 7.0, 7.8), 1.1));
  pose = lerpPose(pose, IDLE, easeInOutCubic(progress(ht, 8, HATCH.settleEnd)));

  const climb = easeInOutCubic(progress(ht, 5.5, 6.5));
  const step = easeInOutCubic(progress(ht, 6.5, 7.3));
  const ox = mix(mix(-11, 3, climb), 0, step);
  const oy = mix(mix(0, rimDU, climb), frontDU, step);

  const feet: number[] = [];
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    const rimX = (front ? 15 : -11) + (i % 2 === 1 ? 3.5 : 0);
    const rimY = rimDU + (i % 2 === 1 ? -2.5 : 0);
    let fx = TUCKED_FEET[i * 2];
    let fy = TUCKED_FEET[i * 2 + 1];
    const reach = front ? progress(ht, 5.15, 5.6) : progress(ht, 5.75, 6.4);
    const r = stepFoot(fx, fy, rimX, rimY, reach, 0);
    fx = r[0];
    fy = r[1];
    const s0 = [6.52, 6.66, 6.84, 6.98][i];
    const down = stepFoot(fx, fy, IDLE_FEET[i * 2], IDLE_FEET[i * 2 + 1] + frontDU, progress(ht, s0, s0 + 0.34), 5);
    feet.push(down[0], down[1]);
  }

  return {
    pose,
    ox,
    oy,
    feet,
    eyeOpen: smoothstep(4.85, 5.25, ht),
    vocal: bump(ht - 5.35, 0.12, 0.35, 0.35) * 0.32 + bump(ht - 7.42, 0.12, 0.45, 0.4) * 0.42,
    life: smoothstep(7.3, 9.2, ht),
    visible: ht >= 4.05,
    inside: ht < 6.5,
    gripping: ht >= 5.15 && ht < 6.5,
  };
}

// ---------------------------------------------------------------------------
// Skeleton (forward kinematics + IK)
// ---------------------------------------------------------------------------

interface Skeleton {
  P: number[];
  C: number[];
  d: number[];
  nu: number[];
  rP: number;
  rM: number;
  rC: number;
  shoulder: number[];
  neck: number[];
  neckR: number[];
  headX: number;
  headY: number;
  headA: number;
  yaw: number;
  jaw: number;
  tail: number[];
  tailR: number[];
  legs: { pts: number[]; radii: number[]; far: boolean; foot: number[] }[];
  reachErr: number;
}

function ik2(hx: number, hy: number, tx: number, ty: number, a: number, b: number, bend: number) {
  'worklet';
  const dx = tx - hx;
  const dy = ty - hy;
  let dd = Math.hypot(dx, dy);
  dd = Math.max(Math.abs(a - b) + 0.01, Math.min(dd, a + b - 0.01));
  const base = Math.atan2(dy, dx);
  const cosA = (a * a + dd * dd - b * b) / (2 * a * dd);
  const A = Math.acos(Math.max(-1, Math.min(1, cosA)));
  const ang = base - bend * A;
  return [hx + Math.cos(ang) * a, hy + Math.sin(ang) * a, hx + Math.cos(base) * dd, hy + Math.sin(base) * dd];
}

function solve(p: Pose, ox: number, oy: number, feet: number[], life: IdleLife, lw: number, t: number, vocal: number): Skeleton {
  'worklet';
  const breath = life.breath * lw;
  const pitch = p.pitch - 0.02 * breath;
  const cy = oy - 27 + p.crouch * 11 - 0.6 * breath;
  const cx = ox + 0.7 * life.sway * lw;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const P = [cx + cp * -15 - sp * 1, cy + sp * -15 + cp * 1];
  const C = [cx + cp * 15 - sp * -2, cy + sp * 15 + cp * -2];
  const len = Math.hypot(C[0] - P[0], C[1] - P[1]);
  const d = [(C[0] - P[0]) / len, (C[1] - P[1]) / len];
  const nu = [d[1], -d[0]];

  const shoulder = [C[0] + nu[0] * 10.5 - d[0] * 5, C[1] + nu[1] * 10.5 - d[1] * 5 - 0.6 * breath];

  const neck: number[] = [C[0] + d[0] * 9 + nu[0] * 5, C[1] + d[1] * 9 + nu[1] * 5];
  const neckR = [8.2, 7.6, 7.0, 6.5, 6.1, 5.9, 5.8];
  let a = p.neck + 0.03 * Math.sin((2 * Math.PI * t) / 6.1) * lw - 0.06 * life.tilt * lw;
  for (let i = 0; i < 6; i++) {
    if (i > 0) a += p.neckBend;
    const lx = neck[neck.length - 2];
    const ly = neck[neck.length - 1];
    neck.push(lx + Math.cos(a) * 4.5, ly + Math.sin(a) * 4.5);
  }
  const headX = neck[neck.length - 2];
  const headY = neck[neck.length - 1];
  const snortJerk = life.snort * lw * 0.06;
  const headA = p.head + (0.05 * Math.sin((2 * Math.PI * t) / 7.3 + 1) - 0.16 * life.tilt - 0.14 * life.chirp - snortJerk) * lw;
  const yaw = p.yaw + (0.06 * Math.sin((2 * Math.PI * t) / 8.9) + 0.1 * life.tilt) * lw;
  const jaw = p.jaw + vocal + (0.2 * life.growl + 0.3 * life.chirp + 0.08 * life.snort) * lw;

  const tail: number[] = [P[0] - d[0] * 10 + nu[0] * 1, P[1] - d[1] * 10 + nu[1] * 1];
  const tailR: number[] = [];
  let ta = p.tail + 0.07 * Math.sin((2 * Math.PI * t) / 5.3) * lw;
  for (let i = 0; i < 12; i++) {
    tailR.push(mix(8.2, 0.9, Math.pow(i / 12, 0.85)));
    const curl = p.tailCurl * (i < 4 ? -0.6 : 1);
    const wave = 0.045 * Math.sin((2 * Math.PI * t) / 5.3 - i * 0.42) * lw;
    const tip = i > 8 ? 0.13 * Math.sin((2 * Math.PI * t) / 2.7 + 1.3) * ((i - 8) / 3) * lw : 0;
    ta += curl + wave + tip;
    const lx = tail[tail.length - 2];
    const ly = tail[tail.length - 1];
    tail.push(lx + Math.cos(ta) * 6.4, ly + Math.sin(ta) * 6.4);
  }
  tailR.push(0.5);

  // legs[0] near front, [1] far front, [2] near hind, [3] far hind.
  const legs: Skeleton['legs'] = [];
  let reachErr = 0;
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    const far = i % 2 === 1;
    const off = far ? [3, -3.2] : [0, 0];
    const fx = feet[i * 2];
    const fy = feet[i * 2 + 1];
    if (front) {
      const hip = [C[0] - nu[0] * 5 + d[0] * 1 + off[0], C[1] - nu[1] * 5 + d[1] * 1 + off[1]];
      const wr = [fx - Math.cos(1.35) * 3.5, fy - Math.sin(1.35) * 3.5];
      const k = ik2(hip[0], hip[1], wr[0], wr[1], 11, 10.5, -1);
      reachErr = Math.max(reachErr, Math.hypot(k[2] - wr[0], k[3] - wr[1]));
      legs.push({ pts: [hip[0], hip[1], k[0], k[1], k[2], k[3], fx, fy], radii: [6.8, 4.7, 3.4, 2.7], far, foot: [fx, fy] });
    } else {
      const hip = [P[0] - nu[0] * 2 + d[0] * 2 + off[0], P[1] - nu[1] * 2 + d[1] * 2 + off[1]];
      const an = [fx - Math.cos(1.2) * 7.5, fy - Math.sin(1.2) * 7.5];
      const k = ik2(hip[0], hip[1], an[0], an[1], 13, 11.5, 1);
      reachErr = Math.max(reachErr, Math.hypot(k[2] - an[0], k[3] - an[1]));
      legs.push({ pts: [hip[0], hip[1], k[0], k[1], k[2], k[3], fx, fy], radii: [10, 5.3, 3.6, 2.9], far, foot: [fx, fy] });
    }
  }

  return {
    P,
    C,
    d,
    nu,
    rP: 12 * (1 + 0.025 * breath),
    rM: 12.8 * (1 + 0.06 * life.belly * lw),
    rC: 14.2 * (1 + 0.08 * breath),
    shoulder,
    neck,
    neckR,
    headX,
    headY,
    headA,
    yaw,
    jaw,
    tail,
    tailR,
    legs,
    reachErr,
  };
}

/** Rig sample without drawing — used by tests to prove no drift and planted feet. */
export function sampleRig(ht: number, rimDU = -40, frontDU = 6) {
  'worklet';
  const stg = staging(ht, rimDU, frontDU);
  const s = solve(stg.pose, stg.ox, stg.oy, stg.feet, idleLife(ht), stg.life, ht, stg.vocal);
  return { cx: (s.P[0] + s.C[0]) / 2, cy: (s.P[1] + s.C[1]) / 2, headX: s.headX, headY: s.headY, reachErr: s.reachErr, feet: stg.feet };
}

// ---------------------------------------------------------------------------
// Head: local geometry (x forward, y down, z toward the viewer) → world
// ---------------------------------------------------------------------------

const HEAD_SCALE = 1.32;

function headPoint(s: Skeleton, lx0: number, ly0: number, lz0: number) {
  'worklet';
  const lx = lx0 * HEAD_SCALE;
  const ly = ly0 * HEAD_SCALE;
  const lz = lz0 * HEAD_SCALE;
  const cyw = Math.cos(s.yaw);
  const syw = Math.sin(s.yaw);
  const x1 = lx * cyw - lz * syw;
  const z1 = lx * syw + lz * cyw;
  const ca = Math.cos(s.headA);
  const sa = Math.sin(s.headA);
  return [s.headX + x1 * ca - ly * sa, s.headY + x1 * sa + ly * ca, z1];
}

function jawPoint(s: Skeleton, lx: number, ly: number, lz: number) {
  'worklet';
  // Hinge under the eye at (2, 2.5).
  const c = Math.cos(s.jaw);
  const sn = Math.sin(s.jaw);
  const dx = lx - 2;
  const dy = ly - 2.5;
  return headPoint(s, 2 + dx * c - dy * sn, 2.5 + dx * sn + dy * c, lz);
}

// ---------------------------------------------------------------------------
// Capsule rig → shader uniforms
// ---------------------------------------------------------------------------

interface Caps {
  a: number[];
  b: number[];
  n: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function cap(c: Caps, A: number[], B: number[], r: number, mat: number, grp: number) {
  'worklet';
  if (c.n >= MAX_CAPS) return;
  const i = c.n * 4;
  c.a[i] = A[0];
  c.a[i + 1] = A[1];
  c.a[i + 2] = A[2];
  c.a[i + 3] = r;
  c.b[i] = B[0];
  c.b[i + 1] = B[1];
  c.b[i + 2] = B[2];
  c.b[i + 3] = mat + grp * 10;
  c.n++;
  c.minX = Math.min(c.minX, A[0] - r, B[0] - r);
  c.maxX = Math.max(c.maxX, A[0] + r, B[0] + r);
  c.minY = Math.min(c.minY, A[1] - r, B[1] - r);
  c.maxY = Math.max(c.maxY, A[1] + r, B[1] + r);
}

const SKIN = 0;
const CHEST = 1;
const HORN = 2;
const EYE = 3;
const G_BODY = 0;
const G_FRONT = 1;
const G_HEAD = 2;

function buildCaps(s: Skeleton, clawCurl: number): Caps {
  'worklet';
  const c: Caps = { a: new Array(MAX_CAPS * 4).fill(0), b: new Array(MAX_CAPS * 4).fill(0), n: 0, minX: 1e9, minY: 1e9, maxX: -1e9, maxY: -1e9 };
  const z0 = (x: number, y: number, z: number) => [x, y, z];

  // Torso: pelvis, belly, chest, shoulder mass.
  const M = [(s.P[0] + s.C[0]) / 2, (s.P[1] + s.C[1]) / 2];
  cap(c, z0(s.P[0], s.P[1], 0), z0(s.P[0], s.P[1], 0), s.rP, SKIN, G_BODY);
  cap(c, z0(s.P[0], s.P[1], 0), z0(s.C[0], s.C[1], 0), s.rM * 0.98, SKIN, G_BODY);
  cap(c, z0(M[0] - s.nu[0] * 2, M[1] - s.nu[1] * 2, 1), z0(M[0] - s.nu[0] * 2, M[1] - s.nu[1] * 2, 1), s.rM, SKIN, G_BODY);
  cap(c, z0(s.C[0], s.C[1], 1), z0(s.C[0], s.C[1], 1), s.rC, CHEST, G_BODY);
  cap(c, z0(s.shoulder[0], s.shoulder[1] + 3, 5), z0(s.shoulder[0], s.shoulder[1] + 3, 5), 7.5, SKIN, G_BODY);

  // Neck.
  for (let i = 0; i < 5; i++) {
    const r = (s.neckR[i] + s.neckR[i + 1]) * 0.5;
    cap(c, z0(s.neck[i * 2], s.neck[i * 2 + 1], 0), z0(s.neck[i * 2 + 2], s.neck[i * 2 + 3], 0), r, CHEST, G_BODY);
  }

  // Head: big rounded skull, snout, jaw, brows, large eyes, two horns.
  cap(c, headPoint(s, 3, -3.5, 0), headPoint(s, 3, -3.5, 0), 9.2 * HEAD_SCALE, SKIN, G_HEAD);
  cap(c, headPoint(s, 9, -1.6, 0), headPoint(s, 18.2, 0.4, 0), 5.0 * HEAD_SCALE, SKIN, G_HEAD);
  cap(c, headPoint(s, 19.4, -0.4, 0), headPoint(s, 19.4, -0.4, 0), 3.7 * HEAD_SCALE, SKIN, G_HEAD);
  cap(c, jawPoint(s, 4, 4.4, 0), jawPoint(s, 15.5, 5.0, 0), 3.3 * HEAD_SCALE, SKIN, G_HEAD);
  for (let side = -1; side <= 1; side += 2) {
    cap(c, headPoint(s, 5, -9.2, 4.0 * side), headPoint(s, 12, -6.0, 3.9 * side), 2.1 * HEAD_SCALE, SKIN, G_HEAD);
    cap(c, headPoint(s, 9.4, -4.4, 4.9 * side), headPoint(s, 9.4, -4.4, 4.9 * side), 3.05 * HEAD_SCALE, EYE, G_HEAD);
    // Horn: three tapering segments sweeping back.
    cap(c, headPoint(s, -1.5, -10.0, 4.0 * side), headPoint(s, -5.0, -14.2, 4.6 * side), 1.35 * HEAD_SCALE, HORN, G_HEAD);
    cap(c, headPoint(s, -5.0, -14.2, 4.6 * side), headPoint(s, -9.2, -16.8, 5.0 * side), 0.85 * HEAD_SCALE, HORN, G_HEAD);
    cap(c, headPoint(s, -9.2, -16.8, 5.0 * side), headPoint(s, -13.6, -17.6, 5.2 * side), 0.4 * HEAD_SCALE, HORN, G_HEAD);
  }

  // Tail: one capsule per bone.
  const ti = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  for (let k = 0; k < ti.length - 1; k++) {
    const i0 = ti[k];
    const i1 = ti[k + 1];
    const r = (s.tailR[i0] + s.tailR[i1]) * 0.5;
    cap(c, z0(s.tail[i0 * 2], s.tail[i0 * 2 + 1], -1), z0(s.tail[i1 * 2], s.tail[i1 * 2 + 1], -1), r, SKIN, G_BODY);
  }

  // Legs + paws + claws. Near legs come toward the viewer, far legs away.
  for (let i = 0; i < 4; i++) {
    const Lg = s.legs[i];
    const front = i < 2;
    const z = Lg.far ? -7.5 : 7.5;
    const g = front ? G_FRONT : G_BODY;
    const p = Lg.pts;
    for (let k = 0; k < 3; k++) {
      const r = (Lg.radii[k] + Lg.radii[k + 1]) * 0.5 * (k === 0 ? 1.08 : 1);
      cap(c, z0(p[k * 2], p[k * 2 + 1], z), z0(p[k * 2 + 2], p[k * 2 + 3], z), r, SKIN, g);
    }
    const fx = Lg.foot[0];
    const fy = Lg.foot[1];
    cap(c, z0(fx - 0.8, fy - 1.6, z), z0(fx + 1.8, fy - 1.4, z), 2.1, SKIN, g);
    const nClaw = Lg.far ? 2 : 3;
    for (let k = 0; k < nClaw; k++) {
      const bx = fx + 2.4 + k * 0.2;
      const bz = z + (k - (nClaw - 1) / 2) * 1.5;
      cap(c, z0(bx, fy - 1.3 + k * 0.1, bz), z0(bx + 2.3 - clawCurl * 0.5, fy + 0.2 + clawCurl * 0.4, bz + 0.3), 0.62, HORN, g);
    }
  }
  return c;
}

// ---------------------------------------------------------------------------
// Vector parts: geometry helpers, wings, spikes, face details
// ---------------------------------------------------------------------------

function splinePath(res: SceneResources, pts: number[], closed: boolean): SkPath {
  'worklet';
  const path = res.Skia.Path.Make();
  const n = pts.length / 2;
  const px = (i: number) => {
    const j = closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i));
    return [pts[j * 2], pts[j * 2 + 1]];
  };
  path.moveTo(pts[0], pts[1]);
  const cnt = closed ? n : n - 1;
  for (let i = 0; i < cnt; i++) {
    const p0 = px(i - 1);
    const p1 = px(i);
    const p2 = px(i + 1);
    const p3 = px(i + 2);
    path.cubicTo(
      p1[0] + (p2[0] - p0[0]) / 6,
      p1[1] + (p2[1] - p0[1]) / 6,
      p2[0] - (p3[0] - p1[0]) / 6,
      p2[1] - (p3[1] - p1[1]) / 6,
      p2[0],
      p2[1]
    );
  }
  if (closed) path.close();
  return path;
}

function tube(res: SceneResources, c: number[], r: number[]): SkPath {
  'worklet';
  const n = c.length / 2;
  const left: number[] = [];
  const right: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    let tx = c[b * 2] - c[a * 2];
    let ty = c[b * 2 + 1] - c[a * 2 + 1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    left.push(c[i * 2] + ty * r[i], c[i * 2 + 1] - tx * r[i]);
    right.push(c[i * 2] - ty * r[i], c[i * 2 + 1] + tx * r[i]);
  }
  const out: number[] = left.slice();
  const lx = c[(n - 1) * 2] - c[(n - 2) * 2];
  const ly = c[(n - 1) * 2 + 1] - c[(n - 2) * 2 + 1];
  const ll = Math.hypot(lx, ly) || 1;
  out.push(c[(n - 1) * 2] + (lx / ll) * r[n - 1] * 0.9, c[(n - 1) * 2 + 1] + (ly / ll) * r[n - 1] * 0.9);
  for (let i = n - 1; i >= 0; i--) out.push(right[i * 2], right[i * 2 + 1]);
  const fx = c[0] - c[2];
  const fy = c[1] - c[3];
  const fl = Math.hypot(fx, fy) || 1;
  out.push(c[0] + (fx / fl) * r[0] * 0.8, c[1] + (fy / fl) * r[0] * 0.8);
  return splinePath(res, out, true);
}

/** Offsets a centreline outward by per-point radii on one side. */
function edgeLine(c: number[], r: number[], side: number, inset: number) {
  'worklet';
  const n = c.length / 2;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    let tx = c[b * 2] - c[a * 2];
    let ty = c[b * 2 + 1] - c[a * 2 + 1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    const rr = Math.max(0, r[i] - inset);
    out.push(c[i * 2] + ty * side * rr, c[i * 2 + 1] - tx * side * rr);
  }
  return out;
}

interface Ctx {
  canvas: SkCanvas;
  res: SceneResources;
  t: number;
  glow: number;
}

/** Shaded vector bone (wing arm/fingers): lit gradient + back rim. */
function bone(ctx: Ctx, path: SkPath, far: boolean) {
  'worklet';
  const { canvas, res } = ctx;
  const S = res.Skia;
  const b = path.getBounds();
  const fill = S.Paint();
  fill.setAntiAlias(true);
  fill.setShader(
    S.Shader.MakeLinearGradient(
      { x: b.x, y: b.y },
      { x: b.x + b.width * 0.3, y: b.y + b.height },
      far ? [rgba(0.11, 0.09, 0.12, 1), rgba(0.04, 0.035, 0.05, 1)] : [rgba(0.3, 0.24, 0.26, 1), rgba(0.08, 0.065, 0.09, 1)],
      null,
      SK.TileClamp as never
    )
  );
  canvas.drawPath(path, fill);
  const rim = S.Paint();
  rim.setStyle(SK.StyleStroke as never);
  rim.setAntiAlias(true);
  rim.setStrokeWidth(0.5);
  rim.setColor(rgba(0.5, 0.56, 1.0, far ? 0.15 : 0.45));
  canvas.drawPath(path, rim);
}

function drawWing(ctx: Ctx, root: number[], w: WingPose, scale: number, far: boolean, attach: number[], flex: number) {
  'worklet';
  const { canvas, res, t } = ctx;
  const S = res.Skia;
  const hum = w.hum - 0.12 * flex;
  const fore = w.fore - 0.08 * flex;
  const E = [root[0] + Math.cos(hum) * 18 * scale, root[1] + Math.sin(hum) * 18 * scale];
  const W = [E[0] + Math.cos(fore) * 24 * scale, E[1] + Math.sin(fore) * 24 * scale];
  const fa = [w.f1 - 0.22 * flex, w.f2 - 0.26 * flex, w.f3 - 0.3 * flex];
  const fl = [34, 40, 32];
  const tips: number[] = [];
  for (let i = 0; i < 3; i++) tips.push(W[0] + Math.cos(fa[i]) * fl[i] * scale, W[1] + Math.sin(fa[i]) * fl[i] * scale);

  const m = S.Path.Make();
  m.moveTo(root[0], root[1]);
  m.lineTo(E[0], E[1]);
  m.lineTo(W[0], W[1]);
  m.lineTo(tips[4], tips[5]);
  const edge = [tips[4], tips[5], tips[2], tips[3], tips[0], tips[1], attach[0], attach[1]];
  for (let i = 0; i < 3; i++) {
    const ax = edge[i * 2];
    const ay = edge[i * 2 + 1];
    const bx = edge[i * 2 + 2];
    const by = edge[i * 2 + 3];
    const pull = 0.24 + 0.02 * Math.sin(t * 2.3 + i * 1.7);
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    m.quadTo(mx + (W[0] - mx) * pull, my + (W[1] - my) * pull, bx, by);
  }
  m.close();

  // Membrane: warm where the key light catches it, darker toward the edges.
  const mp = S.Paint();
  mp.setAntiAlias(true);
  mp.setShader(
    S.Shader.MakeRadialGradient(
      { x: W[0], y: W[1] },
      55 * scale,
      far ? [rgba(0.12, 0.07, 0.11, 0.99), rgba(0.045, 0.03, 0.05, 0.99)] : [rgba(0.34, 0.17, 0.2, 0.98), rgba(0.12, 0.065, 0.12, 0.98)],
      null,
      SK.TileClamp as never
    )
  );
  canvas.drawPath(m, mp);

  // Veins, one faintly molten.
  const veins = S.Paint();
  veins.setStyle(SK.StyleStroke as never);
  veins.setAntiAlias(true);
  veins.setStrokeWidth(0.45);
  veins.setColor(far ? rgba(0.08, 0.05, 0.08, 1) : rgba(0.2, 0.1, 0.16, 1));
  const lit = S.Paint();
  lit.setStyle(SK.StyleStroke as never);
  lit.setAntiAlias(true);
  lit.setStrokeWidth(0.55);
  lit.setMaskFilter(S.MaskFilter.MakeBlur(SK.BlurNormal as never, 0.6, true));
  lit.setColor(rgba(1, 0.45, 0.1, far ? 0 : 0.4 * ctx.glow * (0.7 + 0.3 * Math.sin(t * 0.9))));
  for (let i = 0; i < 3; i++) {
    const ex = (edge[i * 2] + edge[i * 2 + 2]) / 2;
    const ey = (edge[i * 2 + 1] + edge[i * 2 + 3]) / 2;
    const v = S.Path.Make();
    v.moveTo(W[0], W[1]);
    v.quadTo(mix(W[0], ex, 0.5) + 3, mix(W[1], ey, 0.5), mix(W[0], ex, 0.85), mix(W[1], ey, 0.85));
    canvas.drawPath(v, i === 1 ? lit : veins);
  }

  // Back-lit trailing edge (separates the wing from the sky).
  const rim = S.Paint();
  rim.setStyle(SK.StyleStroke as never);
  rim.setAntiAlias(true);
  rim.setStrokeWidth(0.9);
  rim.setMaskFilter(S.MaskFilter.MakeBlur(SK.BlurNormal as never, 0.5, true));
  rim.setColor(rgba(0.5, 0.56, 1.0, far ? 0.18 : 0.55));
  canvas.drawPath(m, rim);

  bone(ctx, tube(res, [root[0], root[1], E[0], E[1], W[0], W[1]], [2.8 * scale, 2.3 * scale, 1.9 * scale]), far);
  for (let i = 0; i < 3; i++) {
    const tx = tips[i * 2];
    const ty = tips[i * 2 + 1];
    bone(ctx, tube(res, [W[0], W[1], mix(W[0], tx, 0.5), mix(W[1], ty, 0.5), tx, ty], [1.5 * scale, 1.0 * scale, 0.3]), far);
  }
  const th = S.Path.Make();
  const ca = fore - 0.9;
  th.moveTo(W[0] + Math.cos(ca + 1.5) * 1.2, W[1] + Math.sin(ca + 1.5) * 1.2);
  th.quadTo(W[0] + Math.cos(ca) * 4, W[1] + Math.sin(ca) * 4, W[0] + Math.cos(ca + 0.5) * 5.2, W[1] + Math.sin(ca + 0.5) * 5.2);
  th.lineTo(W[0] + Math.cos(ca - 1.5) * 1.2, W[1] + Math.sin(ca - 1.5) * 1.2);
  th.close();
  const tp = S.Paint();
  tp.setAntiAlias(true);
  tp.setColor(far ? rgba(0.15, 0.13, 0.12, 1) : rgba(0.5, 0.45, 0.4, 1));
  canvas.drawPath(th, tp);
}

/** Dorsal spikes, drawn behind the body so only the blades show. */
function spikes(ctx: Ctx, pts: number[], count: number, height: number, side: number) {
  'worklet';
  const S = ctx.res.Skia;
  const n = pts.length / 2;
  const path = S.Path.Make();
  for (let k = 0; k < count; k++) {
    const f = (k + 0.5) / count;
    const i = Math.min(n - 2, Math.floor(f * (n - 1)));
    const u = f * (n - 1) - i;
    const x = mix(pts[i * 2], pts[i * 2 + 2], u);
    const y = mix(pts[i * 2 + 1], pts[i * 2 + 3], u);
    let tx = pts[i * 2 + 2] - pts[i * 2];
    let ty = pts[i * 2 + 3] - pts[i * 2 + 1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    const nx = ty * side;
    const ny = -tx * side;
    const h = height * (0.8 + 0.4 * hash(k * 3.1 + count));
    path.moveTo(x - tx * 1.8, y - ty * 1.8);
    path.quadTo(x + nx * h * 0.6, y + ny * h * 0.6, x + nx * h - tx * h * 0.55, y + ny * h - ty * h * 0.55);
    path.lineTo(x + tx * 1.6, y + ty * 1.6);
    path.close();
  }
  const p = S.Paint();
  p.setAntiAlias(true);
  p.setColor(rgba(0.16, 0.13, 0.15, 1));
  ctx.canvas.drawPath(path, p);
  const rim = S.Paint();
  rim.setStyle(SK.StyleStroke as never);
  rim.setAntiAlias(true);
  rim.setStrokeWidth(0.45);
  rim.setColor(rgba(0.5, 0.56, 1.0, 0.5));
  ctx.canvas.drawPath(path, rim);
}

/** Fangs and nostrils on the near side of the face. */
function faceDetails(ctx: Ctx, s: Skeleton) {
  'worklet';
  const S = ctx.res.Skia;
  const canvas = ctx.canvas;
  const fang = S.Paint();
  fang.setAntiAlias(true);
  fang.setColor(rgba(0.86, 0.8, 0.7, 1));
  const teeth = [
    [16.2, 4.3, 2.6, 2.2],
    [13.2, 4.6, 3.2, 1.6],
    [10.4, 4.9, 3.6, 1.3],
  ];
  for (let i = 0; i < teeth.length; i++) {
    const [x, y, z, len] = teeth[i];
    const a = headPoint(s, x - 0.75, y - 0.4, z);
    const b = headPoint(s, x + 0.75, y - 0.4, z);
    const tip = headPoint(s, x + 0.1, y + len, z);
    const p = S.Path.Make();
    p.moveTo(a[0], a[1]);
    p.lineTo(b[0], b[1]);
    p.lineTo(tip[0], tip[1]);
    p.close();
    canvas.drawPath(p, fang);
  }
  const nose = S.Paint();
  nose.setAntiAlias(true);
  nose.setColor(rgba(0.015, 0.01, 0.015, 0.95));
  for (let side = -1; side <= 1; side += 2) {
    const c = headPoint(s, 20.8, -2.0, 1.7 * side);
    if (c[2] < 0) continue;
    canvas.save();
    canvas.translate(c[0], c[1]);
    canvas.rotate((s.headA * 180) / Math.PI + 20, 0, 0);
    canvas.drawOval(S.XYWHRect(-1.2, -0.6, 2.4, 1.2), nose);
    canvas.restore();
  }
}

function drawDragon3D(ctx: Ctx, s: Skeleton, pose: Pose, life: IdleLife, lw: number, eyeOpen: number, layer: number, DS: number) {
  'worklet';
  const { canvas, res } = ctx;
  const S = res.Skia;
  const flex = life.flex * lw;
  const attach = [s.P[0] + s.nu[0] * 9, s.P[1] + s.nu[1] * 9];
  const wingRootFar = [s.shoulder[0] + 3, s.shoulder[1] - 3.2];

  if (layer !== 2) {
    drawWing(ctx, wingRootFar, pose.wf, 0.9, true, [attach[0] + 3, attach[1] - 3.2], flex);
    // Spikes behind the silhouette: neck, back and the first half of the tail.
    spikes(ctx, edgeLine(s.neck, s.neckR, 1, 1.4), 5, 3.6, 1);
    const { P, C, nu, rP, rM, rC } = s;
    const M = [(P[0] + C[0]) / 2, (P[1] + C[1]) / 2];
    spikes(ctx, [P[0] + nu[0] * (rP - 1.5), P[1] + nu[1] * (rP - 1.5), M[0] + nu[0] * (rM - 1.5), M[1] + nu[1] * (rM - 1.5), C[0] + nu[0] * (rC - 2), C[1] + nu[1] * (rC - 2)], 5, 4.2, 1);
    spikes(ctx, edgeLine(s.tail.slice(0, 16), s.tailR.slice(0, 8), -1, 1.0), 6, 3.0, -1);
  }

  const caps = buildCaps(s, life.claw * lw);
  const lookDir = [Math.cos(s.headA) * Math.cos(s.yaw) * 0.6, Math.sin(s.headA) * Math.cos(s.yaw) * 0.6 - 0.05, Math.sin(s.yaw) * 0.6 + 0.8];
  const paint = S.Paint();
  paint.setShader(
    res.dragon.makeShader([
      ...caps.a,
      ...caps.b,
      DS,
      ctx.t,
      life.blink * lw,
      eyeOpen,
      lookDir[0],
      lookDir[1],
      lookDir[2],
      (0.35 + 0.35 * life.breath * lw) * ctx.glow * eyeOpen,
      ctx.glow,
      layer,
    ])
  );
  canvas.drawRect(S.XYWHRect(caps.minX - 2, caps.minY - 2, caps.maxX - caps.minX + 4, caps.maxY - caps.minY + 4), paint);

  if (layer !== 2) {
    drawWing(ctx, s.shoulder, pose.wn, 1, false, attach, flex);
    faceDetails(ctx, s);
    // Eye glow.
    const eye = headPoint(s, 9.4, -4.4, 4.9);
    const open = eyeOpen * (1 - life.blink * lw);
    radialGlow(canvas, res, eye[0], eye[1], 9, 1, 0.8, RGB.orange, 0.42 * open * ctx.glow, [0, 0.35, 1], [0.8, 0.25, 0]);
  }
}

// ---------------------------------------------------------------------------
// Shell fracture geometry (egg-normalised: x, y in -1..1, y up)
// ---------------------------------------------------------------------------

const CRACK = [-1.1, 0.1, -0.8, 0.17, -0.55, 0.07, -0.32, 0.16, -0.1, 0.05, 0.12, 0.15, 0.35, 0.06, 0.58, 0.16, 0.8, 0.08, 1.1, 0.14];
const SPLIT_L = [-0.32, 0.16, -0.36, 0.38, -0.27, 0.58, -0.33, 0.8, -0.28, 1.1];
const SPLIT_R = [0.35, 0.06, 0.3, 0.3, 0.4, 0.52, 0.33, 0.75, 0.38, 1.1];

function polyPath(res: SceneResources, pts: number[], W: number, H: number, close: boolean) {
  'worklet';
  const p = res.Skia.Path.Make();
  for (let i = 0; i < pts.length; i += 2) {
    const x = (W / 2) * (1 + pts[i]);
    const y = (H / 2) * (1 - pts[i + 1]);
    if (i === 0) p.moveTo(x, y);
    else p.lineTo(x, y);
  }
  if (close) p.close();
  return p;
}

function slicePts(pts: number[], from: number, to: number) {
  'worklet';
  return pts.slice(from * 2, to * 2 + 2);
}

function reversePts(pts: number[]) {
  'worklet';
  const out: number[] = [];
  for (let i = pts.length - 2; i >= 0; i -= 2) out.push(pts[i], pts[i + 1]);
  return out;
}

function partialPts(pts: number[], k: number) {
  'worklet';
  const n = pts.length / 2;
  const f = clamp01(k) * (n - 1);
  const i = Math.floor(f);
  const out = pts.slice(0, (i + 1) * 2);
  if (i < n - 1) {
    const u = f - i;
    out.push(mix(pts[i * 2], pts[i * 2 + 2], u), mix(pts[i * 2 + 1], pts[i * 2 + 3], u));
  }
  return out;
}

export interface EggUniforms {
  crack: number;
  heat: number;
  magic: number;
  flash: number;
  ground: number;
}

function drawEggPiece(
  canvas: SkCanvas,
  res: SceneResources,
  L: SceneLayout,
  t: number,
  u: EggUniforms,
  x: number,
  y: number,
  angle: number,
  pivotX: number,
  pivotY: number,
  clip: SkPath | null,
  dissolve: number
) {
  'worklet';
  if (dissolve >= 0.999) return;
  const S = res.Skia;
  const paint = S.Paint();
  paint.setShader(res.egg.makeShader([L.eggW, L.eggH, t, u.crack, u.heat, u.magic, 0.44, u.flash, u.ground, 0, dissolve]));
  canvas.save();
  canvas.translate(x - L.eggW / 2 + pivotX, y - L.eggH / 2 + pivotY);
  canvas.rotate((angle * 180) / Math.PI, 0, 0);
  canvas.translate(-pivotX, -pivotY);
  if (clip) canvas.clipPath(clip, SK.ClipIntersect as never, true);
  canvas.drawRect(S.XYWHRect(0, 0, L.eggW, L.eggH), paint);
  canvas.restore();
}

function crackStroke(canvas: SkCanvas, res: SceneResources, path: SkPath, alpha: number, width: number) {
  'worklet';
  if (alpha <= 0.003) return;
  const S = res.Skia;
  const g = S.Paint();
  g.setStyle(SK.StyleStroke as never);
  g.setStrokeWidth(width * 3);
  g.setBlendMode(SK.BlendPlus as never);
  g.setMaskFilter(S.MaskFilter.MakeBlur(SK.BlurNormal as never, width * 2, true));
  g.setColor(rgba(1, 0.42, 0.08, alpha * 0.45));
  canvas.drawPath(path, g);
  const c = S.Paint();
  c.setStyle(SK.StyleStroke as never);
  c.setStrokeWidth(width);
  c.setStrokeJoin(SK.JoinRound as never);
  c.setAntiAlias(true);
  c.setBlendMode(SK.BlendPlus as never);
  c.setColor(rgba(1, 0.72, 0.38, alpha));
  canvas.drawPath(path, c);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export interface HatchFrame {
  ht: number;
  t: number;
  glow: number;
  density: number;
  reducedMotion: boolean;
  egg: EggUniforms;
}

/** Dragon units → pixels, chosen so the spread wings and tail always fit. */
export function dragonScale(L: SceneLayout, w: number, h: number) {
  'worklet';
  return Math.min(L.eggH / 84, (w * 0.9) / 150, (L.platY - h * 0.09) / 122);
}

export function drawHatch(canvas: SkCanvas, res: SceneResources, L: SceneLayout, w: number, h: number, f: HatchFrame) {
  'worklet';
  const { ht, t } = f;
  const S = res.Skia;
  const W = L.eggW;
  const H = L.eggH;
  const rm = f.reducedMotion;

  // ---- Shell motion: vibration and thumps from inside ----
  const awaken = progress(ht, 0, HATCH.awakenEnd);
  let jx = 0;
  let jy = 0;
  let jr = 0;
  if (ht < 4.05 && !rm) {
    const amp = 0.3 + 1.4 * awaken + 0.8 * progress(ht, 2, 4);
    jx = noise1(t * 46) * amp;
    jy = noise1(t * 39 + 5) * amp * 0.5;
    const thumps = [1.1, 1.7, 2.3, 2.9, 3.4, 3.8];
    for (let i = 0; i < thumps.length; i++) {
      const a = ht - thumps[i];
      if (a >= 0 && a < 0.5) {
        const e = Math.exp(-a * 9) * Math.sin(a * 30);
        jr += e * (i % 2 === 0 ? 0.035 : -0.03) * (i < 2 ? 0.5 : 1);
        jy -= Math.exp(-a * 12) * 2.2 * (i < 2 ? 0.5 : 1);
      }
    }
  }
  const sx = L.eggX + jx;
  const sy = L.eggY + jy;
  const pivotX = W / 2;
  const pivotY = H;

  const egg: EggUniforms = { ...f.egg };
  egg.heat = f.egg.heat * (1 + 0.7 * awaken + 0.5 * progress(ht, 2, 4)) * mix(1, 0.5, progress(ht, 4.2, 7));
  egg.crack = Math.min(1.25, f.egg.crack + 0.15 * awaken);
  egg.flash = f.egg.flash + 0.35 * Math.exp(-Math.max(0, ht - 4) * 6) * (ht >= 4 ? 1 : 0);

  // Every piece of shell burns away into embers: the cap mid-flight, the
  // empty lower shell once the hatchling has stepped out.
  const capDissolve = progress(ht, 4.2, 4.95);
  const lowerDissolve = progress(ht, 6.9, HATCH.shellGone);
  const broken = ht >= 4.0;
  const rimY = sy - H * 0.06;

  const DS = dragonScale(L, w, h);
  const baseX = L.eggX + 3 * DS;
  const baseY = L.platY - L.eggH * 0.035;
  const rimDU = (L.eggY - H * 0.06 - baseY) / DS;
  const frontDU = (L.platR * L.squash * 0.28) / DS;

  const stg = staging(ht, rimDU, frontDU);
  const life = idleLife(ht);
  const lw = stg.life;

  // Once the dragon stands: soft violet backlight haze and contact shadows.
  const standK = smoothstep(6.8, 7.3, ht);
  if (standK > 0) {
    radialGlow(canvas, res, baseX, baseY - 48 * DS, 70 * DS, 1.15, 0.9, [0.4, 0.42, 0.9], 0.2 * standK * f.glow, [0, 0.5, 1], [0.9, 0.35, 0]);
    radialGlow(canvas, res, baseX + 6 * DS, baseY + frontDU * DS, 46 * DS, 1, 0.3, RGB.orange, 0.18 * standK * f.glow, [0, 0.5, 1], [0.8, 0.25, 0]);
    const shadow = S.Paint();
    shadow.setShader(S.Shader.MakeRadialGradient({ x: 0, y: 0 }, 1, [rgba(0, 0, 0, 0.6 * standK), rgba(0, 0, 0, 0)], [0.25, 1], SK.TileClamp as never));
    canvas.save();
    canvas.translate(baseX + 2 * DS, baseY + frontDU * DS);
    canvas.scale(30 * DS, 5.5 * DS);
    canvas.drawCircle(0, 0, 1, shadow);
    canvas.restore();
    const s0 = solve(stg.pose, stg.ox, stg.oy, stg.feet, life, lw, ht, stg.vocal);
    for (let i = 0; i < 4; i++) {
      const ft = s0.legs[i].foot;
      canvas.save();
      canvas.translate(baseX + (ft[0] + 1.5) * DS, baseY + (ft[1] + 0.4) * DS);
      canvas.scale(5.5 * DS, 1.5 * DS);
      canvas.drawCircle(0, 0, 1, shadow);
      canvas.restore();
    }
  }

  const interior = () => {
    if (!broken || lowerDissolve >= 0.999) return;
    canvas.save();
    canvas.translate(sx - W / 2 + pivotX, sy - H / 2 + pivotY);
    canvas.rotate((jr * 180) / Math.PI, 0, 0);
    canvas.translate(-pivotX, -pivotY);
    const ip = S.Paint();
    const cx = W / 2;
    const cy = H * 0.45;
    const fade = 1 - lowerDissolve;
    ip.setShader(
      S.Shader.MakeRadialGradient(
        { x: cx, y: cy + H * 0.05 },
        W * 0.48,
        [rgba(0.55, 0.16, 0.03, 0.95 * fade * mix(1, 0.4, progress(ht, 4.5, 7))), rgba(0.04, 0.02, 0.02, fade)],
        [0, 1],
        SK.TileClamp as never
      )
    );
    canvas.drawOval(S.XYWHRect(cx - W * 0.46, cy - W * 0.12, W * 0.92, W * 0.26), ip);
    canvas.restore();
  };

  const lowerClip = polyPath(res, [...CRACK, 1.15, -1.15, -1.15, -1.15], W, H, true);
  const frontShell = () => {
    if (!broken) {
      drawEggPiece(canvas, res, L, t, egg, sx, sy, jr, pivotX, pivotY, null, 0);
      return;
    }
    if (lowerDissolve >= 0.999) return;
    drawEggPiece(canvas, res, L, t, egg, sx, sy, jr, pivotX, pivotY, lowerClip, lowerDissolve);
    canvas.save();
    canvas.translate(sx - W / 2 + pivotX, sy - H / 2 + pivotY);
    canvas.translate(-pivotX, -pivotY);
    canvas.clipPath(polyPath(res, [-0.98, 1, 0.98, 1, 0.98, -1, -0.98, -1], W, H, true), SK.ClipIntersect as never, true);
    crackStroke(canvas, res, polyPath(res, CRACK, W, H, false), (0.25 + 0.75 * Math.exp(-(ht - 4) * 0.8)) * (1 - lowerDissolve) * f.glow, 1.3);
    canvas.restore();
  };

  const capL = polyPath(res, [...slicePts(CRACK, 0, 3), ...SPLIT_L.slice(2), -1.15, 1.15], W, H, true);
  const capM = polyPath(res, [...slicePts(CRACK, 3, 6), ...SPLIT_R.slice(2), ...reversePts(SPLIT_L).slice(0, -2)], W, H, true);
  const capR = polyPath(res, [...slicePts(CRACK, 6, 9), 1.15, 1.15, ...reversePts(SPLIT_R).slice(0, -2)], W, H, true);
  const piecePos = (cx: number, cy: number, vx: number, vy: number) => {
    const a = Math.max(0, ht - 4);
    return [cx + vx * a, cy + vy * a + 0.5 * H * 5 * a * a, a];
  };
  const piece = (clip: SkPath, cx: number, cy: number, vx: number, vy: number, spin: number) => {
    const p = piecePos(cx, cy, vx, vy);
    drawEggPiece(canvas, res, L, t, egg, sx - W / 2 + p[0], sy - H / 2 + p[1], spin * p[2], W / 2, H / 2, clip, capDissolve);
  };

  if (broken && capDissolve < 1) piece(capM, W / 2, H * 0.28, W * 0.1, -H * 1.5, -1.2);
  interior();

  const ctx: Ctx = { canvas, res, t: ht, glow: f.glow };
  const drawDragon = (layer: number) => {
    const s = solve(stg.pose, stg.ox, stg.oy, stg.feet, life, lw, ht, stg.vocal);
    canvas.save();
    if (stg.inside && layer !== 2) {
      const inside = S.Path.Make();
      inside.addOval(S.XYWHRect(sx - W * 0.47, sy - H * 0.49, W * 0.94, H * 0.98));
      inside.addRect(S.XYWHRect(-w, -h, w * 3, rimY + h + H * 0.03));
      canvas.clipPath(inside, SK.ClipIntersect as never, true);
    }
    canvas.translate(baseX, baseY);
    canvas.scale(DS, DS);
    drawDragon3D(ctx, s, stg.pose, life, lw, stg.eyeOpen, layer, DS);
    canvas.restore();
  };

  if (stg.visible && stg.inside) drawDragon(stg.gripping ? 1 : 0);
  frontShell();
  if (stg.visible && stg.inside && stg.gripping) drawDragon(2);

  if (!broken && ht >= 2) {
    canvas.save();
    canvas.translate(sx - W / 2 + pivotX, sy - H / 2 + pivotY);
    canvas.rotate((jr * 180) / Math.PI, 0, 0);
    canvas.translate(-pivotX, -pivotY);
    const eggClip = S.Path.Make();
    eggClip.addOval(S.XYWHRect(W * 0.03, H * 0.01, W * 0.94, H * 0.98));
    canvas.clipPath(eggClip, SK.ClipIntersect as never, true);
    const k = progress(ht, 2.2, 3.5);
    const pulse = 0.75 + 0.25 * Math.sin(ht * 9);
    crackStroke(canvas, res, polyPath(res, reversePts(partialPts(reversePts(CRACK), k)), W, H, false), pulse * f.glow, 1.1);
    crackStroke(canvas, res, polyPath(res, partialPts(SPLIT_L, progress(ht, 2.9, 3.8)), W, H, false), pulse * f.glow, 0.9);
    crackStroke(canvas, res, polyPath(res, partialPts(SPLIT_R, progress(ht, 3.1, 3.9)), W, H, false), pulse * f.glow, 0.9);
    canvas.restore();
  }

  if (broken && capDissolve < 1) {
    piece(capL, W * 0.2, H * 0.3, -W * 1.1, -H * 1.3, -2.4);
    piece(capR, W * 0.8, H * 0.32, W * 1.2, -H * 1.1, 2.1);
  }

  if (stg.visible && !stg.inside) drawDragon(0);

  const spill = progress(ht, 3.6, 4.05) * (1 - progress(ht, 4.2, 6.2));
  if (spill > 0) radialGlow(canvas, res, sx, rimY, W * 0.9, 1, 0.55, RGB.orange, spill * 0.45 * f.glow, [0, 0.4, 1], [0.7, 0.2, 0]);

  // ---- Particles: chips that fade, embers where the shell burns away ----
  const norm = newBatch();
  const add = newBatch();
  const dens = Math.max(0.3, f.density);
  const bursts = [2.3, 2.9, 3.4, 3.8, 4.0];
  for (let b = 0; b < bursts.length; b++) {
    const a = ht - bursts[b];
    if (a < 0 || a > 0.9) continue;
    const n = Math.round((b === 4 ? 5 : 2) * dens);
    for (let i = 0; i < n; i++) {
      const seed = b * 13.7 + i;
      const cx = sx + (hash(seed) - 0.5) * W * 0.8;
      const cy = rimY + (hash(seed * 1.7) - 0.5) * 6;
      const vx = (hash(seed * 2.3) - 0.5) * W * 1.4;
      const vy = -H * (0.4 + hash(seed * 3.1) * 0.6);
      const yy = cy + vy * a + 0.5 * H * 6 * a * a;
      const xx = cx + vx * a;
      const k = a / 0.9;
      pushSprite(res, norm, SPRITE.shard, xx, yy, 3 + hash(seed * 5.5) * 2.5, hash(seed * 6.1) * 6 + a * 8, 0.09, 0.085, 0.09, 1 - smoothstep(0.4, 1, k));
      pushSprite(res, add, SPRITE.glow, xx, yy, 5, 0, 1, 0.55, 0.15, Math.sin(Math.PI * k) * 0.7);
    }
  }
  // Cap pieces dissolving into embers mid-air.
  if (capDissolve > 0 && capDissolve < 1) {
    const pcs = [
      [W * 0.2, H * 0.3, -W * 1.1, -H * 1.3],
      [W * 0.8, H * 0.32, W * 1.2, -H * 1.1],
      [W / 2, H * 0.28, W * 0.1, -H * 1.5],
    ];
    for (let p = 0; p < pcs.length; p++) {
      const pos = piecePos(pcs[p][0], pcs[p][1], pcs[p][2], pcs[p][3]);
      for (let i = 0; i < Math.round(4 * dens); i++) {
        const seed = p * 7.3 + i * 1.9;
        const x = sx - W / 2 + pos[0] + (hash(seed) - 0.5) * W * 0.3;
        const y = sy - H / 2 + pos[1] + (hash(seed * 2.1) - 0.5) * H * 0.15 - capDissolve * 12;
        pushSprite(res, add, SPRITE.glow, x, y, 5 + hash(seed * 3.3) * 2, 0, 1, 0.55, 0.14, Math.sin(Math.PI * capDissolve) * 0.75);
      }
    }
  }
  // Lower shell burning away behind the hatchling.
  if (lowerDissolve > 0 && lowerDissolve < 1) {
    for (let i = 0; i < Math.round(10 * dens); i++) {
      const k = clamp01(lowerDissolve * 1.3 - hash(i * 2.7) * 0.3);
      if (k <= 0) continue;
      const x = sx + (hash(i * 1.3) - 0.5) * W * 0.85;
      const y = sy + H * (0.05 + hash(i * 3.9) * 0.4) - k * H * 0.35;
      pushSprite(res, add, SPRITE.glow, x + Math.sin(k * 4 + i) * 4, y, 5 + hash(i * 4.4) * 2, 0, 1, 0.55, 0.14, Math.sin(Math.PI * k) * 0.7);
    }
  }
  // Embers stirred by the wings opening.
  for (let i = 0; i < Math.round(4 * dens); i++) {
    const a = ht - (7.15 + i * 0.12);
    if (a < 0 || a > 4) continue;
    const x0 = baseX + (hash(i * 3.3) - 0.6) * 60 * DS;
    const y0 = baseY - (45 + hash(i * 1.9) * 30) * DS;
    pushSprite(res, add, SPRITE.glow, x0 + Math.sin(a * 0.9 + i) * 6, y0 - a * 14, 5 + hash(i * 2.2) * 2, 0, 1, 0.55, 0.14, Math.sin(Math.PI * (a / 4)) * 0.55);
  }
  flushBatch(canvas, res, norm, false);
  flushBatch(canvas, res, add, true);
}
