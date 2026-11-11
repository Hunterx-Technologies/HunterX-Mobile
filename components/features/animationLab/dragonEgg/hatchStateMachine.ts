// Stage 2 — Shadow Hatchling. The hatching sequence is a pure function of one
// clock, `hatchT` (seconds since the hatch started; < 0 = the egg is still
// waiting). Every control simply sets that clock, so transitions are
// deterministic and safe to interrupt at any moment:
//
//   EGG_IDLE → EGG_AWAKENING → SHELL_BREAKING → DRAGON_EMERGING
//            → DRAGON_REVEAL → SHELL_CLEANUP → DRAGON_IDLE
//
// The shell finishes dissolving (8.6 s) before SHELL_CLEANUP ends, so
// DRAGON_IDLE never starts with a fragment on screen. Every idle motion is
// periodic in continuous time, so the idle loops forever with no seam.

export const HATCH = {
  awakenEnd: 2,
  breakEnd: 4,
  emergeEnd: 6.5,
  revealEnd: 8,
  /** All shell pieces are gone by `shellGone`, before cleanup ends. */
  shellGone: 8.6,
  cleanupEnd: 9,
  /** Fully settled into the breathing idle (start point for "Idle Only"). */
  settleEnd: 10,
} as const;

export const HatchState = {
  EggIdle: 0,
  EggAwakening: 1,
  ShellBreaking: 2,
  DragonEmerging: 3,
  DragonReveal: 4,
  ShellCleanup: 5,
  DragonIdle: 6,
} as const;

export type HatchStateCode = (typeof HatchState)[keyof typeof HatchState];

export const HATCH_STATE_IDS: Record<HatchStateCode, string> = {
  0: 'EGG_IDLE',
  1: 'EGG_AWAKENING',
  2: 'SHELL_BREAKING',
  3: 'DRAGON_EMERGING',
  4: 'DRAGON_REVEAL',
  5: 'SHELL_CLEANUP',
  6: 'DRAGON_IDLE',
};

export function hatchStateAt(hatchT: number): HatchStateCode {
  'worklet';
  if (hatchT < 0) return HatchState.EggIdle;
  if (hatchT < HATCH.awakenEnd) return HatchState.EggAwakening;
  if (hatchT < HATCH.breakEnd) return HatchState.ShellBreaking;
  if (hatchT < HATCH.emergeEnd) return HatchState.DragonEmerging;
  if (hatchT < HATCH.revealEnd) return HatchState.DragonReveal;
  if (hatchT < HATCH.cleanupEnd) return HatchState.ShellCleanup;
  return HatchState.DragonIdle;
}

export type HatchAction = 'playEvolution' | 'replayHatching' | 'playIdle' | 'resetToEgg';

/** The hatch clock each action jumps to. Pause/resume use the shared play flag. */
export function hatchTimeFor(action: HatchAction): number {
  'worklet';
  switch (action) {
    case 'playEvolution':
    case 'replayHatching':
      return 0;
    case 'playIdle':
      return HATCH.settleEnd;
    case 'resetToEgg':
      return -1;
  }
  return -1;
}
