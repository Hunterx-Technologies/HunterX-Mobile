// Small worklet-safe math helpers shared by the scene and the headless renderer.

export function clamp(x: number, lo: number, hi: number) {
  'worklet';
  return x < lo ? lo : x > hi ? hi : x;
}

export function clamp01(x: number) {
  'worklet';
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function mix(a: number, b: number, t: number) {
  'worklet';
  return a + (b - a) * t;
}

export function smoothstep(e0: number, e1: number, x: number) {
  'worklet';
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/** 0 → 1 over [a, b], linear and clamped. */
export function progress(x: number, a: number, b: number) {
  'worklet';
  return clamp01((x - a) / (b - a));
}

export function easeInOutCubic(t: number) {
  'worklet';
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function easeOutCubic(t: number) {
  'worklet';
  return 1 - Math.pow(1 - t, 3);
}

/** Ease out with a gentle overshoot (s ≈ 0.9 → ~3%) before settling at 1. */
export function easeOutBack(t: number, s = 0.9) {
  'worklet';
  const x = t - 1;
  return 1 + (s + 1) * x * x * x + s * x * x;
}

export function easeOutExpo(t: number) {
  'worklet';
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

/** Deterministic 0..1 hash of a number. */
export function hash(n: number) {
  'worklet';
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function fract(x: number) {
  'worklet';
  return x - Math.floor(x);
}

/**
 * Double "lub-dub" heartbeat, 0..1, period `period`. Both beats sit inside the
 * cycle, so the value is ~0 at the wrap point and the loop never jumps.
 */
export function heartbeat(t: number, period: number) {
  'worklet';
  const ph = fract(t / period);
  const a = (ph - 0.18) / 0.055;
  const b = (ph - 0.38) / 0.075;
  return Math.exp(-a * a) + 0.62 * Math.exp(-b * b);
}

/** Smooth 1D value noise for camera shake, in -1..1. */
export function noise1(x: number) {
  'worklet';
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return mix(hash(i), hash(i + 1), u) * 2 - 1;
}
