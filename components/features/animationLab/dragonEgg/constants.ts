// Dragon Egg Awakening — shared constants. Kept free of runtime imports so the
// same module runs in the app (as worklets) and in the headless Node renderer
// (scripts/dragon-egg/render.mjs).

/** Cinematic timeline, in scene seconds (scaled by the speed control). */
export const TIMELINE = {
  stormEnd: 2,
  descentStart: 2,
  impact: 4,
  /** The rune platform manifests beneath the landed egg — never before impact. */
  runeRevealStart: 4.5,
  runeRevealEnd: 6,
  awakenStart: 6,
  awakenEnd: 9,
  cinematicEnd: 12,
  /** How long "Fully Awakened" holds before settling into Idle. */
  fullyAwakenedHold: 1.6,
  /** Seconds of the idle heartbeat. Everything idle is a function of time, so it never jumps. */
  heartbeatPeriod: 1.45,
} as const;

/** Charge needed (0..1) for a long-press release to fully awaken the egg. */
export const CHARGE_THRESHOLD = 0.65;
/** Seconds of holding to reach full charge (at 1x speed). */
export const CHARGE_TIME = 1.8;
/** Taps closer together than this are merged, so rapid tapping can't stack effects. */
export const TAP_DEBOUNCE = 0.12;
/** Ring buffer size for overlapping tap pulses. */
export const TAP_SLOTS = 4;

export type QualityMode = 'performance' | 'balanced' | 'ultra';

export interface QualityPreset {
  label: string;
  /** fBm octaves in the storm/ground shader. */
  octaves: number;
  /** Egg shader detail: 0 = one crack layer, 1 = full. */
  eggDetail: number;
  embers: number;
  motes: number;
  smoke: number;
  dust: number;
  rocks: number;
  sparks: number;
  burst: number;
  /** Motion-blur ghost copies of the falling egg. */
  ghosts: number;
  /** Extra glow passes on the rune circle. */
  runeGlow: number;
}

export const QUALITY_PRESETS: Record<QualityMode, QualityPreset> = {
  performance: {
    label: 'Performance',
    octaves: 3,
    eggDetail: 0,
    embers: 34,
    motes: 20,
    smoke: 6,
    dust: 16,
    rocks: 10,
    sparks: 22,
    burst: 20,
    ghosts: 0,
    runeGlow: 1,
  },
  balanced: {
    label: 'Balanced',
    octaves: 4,
    eggDetail: 1,
    embers: 64,
    motes: 40,
    smoke: 10,
    dust: 28,
    rocks: 16,
    sparks: 40,
    burst: 34,
    ghosts: 2,
    runeGlow: 2,
  },
  ultra: {
    label: 'Ultra',
    octaves: 5,
    eggDetail: 1,
    embers: 110,
    motes: 70,
    smoke: 16,
    dust: 42,
    rocks: 24,
    sparks: 64,
    burst: 56,
    ghosts: 3,
    runeGlow: 3,
  },
};

/** Numeric Skia enum values (mirrors @shopify/react-native-skia), so this file needs no runtime import. */
export const SK = {
  BlendSrcOver: 3,
  BlendPlus: 12,
  BlendModulate: 13,
  BlendScreen: 14,
  BlendMultiply: 24,
  TileClamp: 0,
  StyleFill: 0,
  StyleStroke: 1,
  CapRound: 1,
  JoinRound: 1,
  BlurNormal: 0,
  ClipIntersect: 1,
  ColorRGBA8888: 4,
  AlphaPremul: 2,
} as const;

/** HunterX palette as linear-ish 0..1 RGB triplets for drawing code. */
export const RGB = {
  orange: [0.996, 0.357, 0.004],
  red: [0.945, 0.153, 0.188],
  purple: [0.616, 0.306, 0.867],
  blue: [0.357, 0.549, 1.0],
  silver: [0.722, 0.776, 0.82],
  hot: [1.0, 0.83, 0.55],
  white: [1, 1, 1],
  dust: [0.13, 0.11, 0.1],
  smoke: [0.11, 0.1, 0.13],
  rock: [0.2, 0.18, 0.17],
} as const;

/** Runtime settings the developer panel controls. Mirrored into a shared value. */
export interface LabSettings {
  speed: number;
  glow: number;
  density: number;
  quality: QualityMode;
  particles: boolean;
  smoke: boolean;
  runeRotation: boolean;
  sound: boolean;
}

export const DEFAULT_SETTINGS: LabSettings = {
  speed: 1,
  glow: 1,
  density: 1,
  quality: 'balanced',
  particles: true,
  smoke: true,
  runeRotation: true,
  sound: true,
};
