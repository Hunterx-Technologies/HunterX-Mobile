// Predictable state machine for the dragon egg. Pure and worklet-safe: it runs
// on the UI thread every frame, and the same reducer is unit tested in Jest.
//
//   Dormant ──(t ≥ 6s)──▶ Awakening ──(t ≥ 9s)──▶ Fully Awakened ──(hold)──▶ Idle
//                             │  ▲                     │  ▲                   │  ▲
//                 long press  ▼  │ release (weak)      ▼  │ release (strong)   ▼  │
//                           Charging ───────────────────────────────────────────┘
//
// Taps never change state (they're one-shot effects), so repeated taps can't
// interrupt a transition. Long presses are ignored until the egg has landed.

import { CHARGE_THRESHOLD, TIMELINE } from './constants';

export const EggState = {
  Dormant: 0,
  Charging: 1,
  Awakening: 2,
  FullyAwakened: 3,
  Idle: 4,
} as const;

export type EggStateCode = (typeof EggState)[keyof typeof EggState];

export const EGG_STATE_LABELS: Record<EggStateCode, string> = {
  0: 'Dormant',
  1: 'Charging',
  2: 'Awakening',
  3: 'Fully Awakened',
  4: 'Idle',
};

export interface EggMachine {
  state: EggStateCode;
  /** Scene time the current state was entered. */
  since: number;
  /** Where a weak long-press release returns to. */
  resume: EggStateCode;
}

export type EggEvent =
  | { type: 'tick'; t: number }
  | { type: 'pressStart'; t: number }
  | { type: 'pressEnd'; t: number; charge: number }
  /** Timeline jump (replay, restart, dev "trigger awakening/idle"). */
  | { type: 'seek'; t: number };

/** The state the cinematic alone would be in at time `t`. */
export function machineAt(t: number): EggMachine {
  'worklet';
  const { awakenStart, awakenEnd, fullyAwakenedHold } = TIMELINE;
  if (t < awakenStart) return { state: EggState.Dormant, since: 0, resume: EggState.Dormant };
  if (t < awakenEnd) return { state: EggState.Awakening, since: awakenStart, resume: EggState.Awakening };
  if (t < awakenEnd + fullyAwakenedHold) {
    return { state: EggState.FullyAwakened, since: awakenEnd, resume: EggState.Idle };
  }
  return { state: EggState.Idle, since: awakenEnd + fullyAwakenedHold, resume: EggState.Idle };
}

/** Taps (energy pulses) are accepted once the egg has landed and isn't charging. */
export function canTap(m: EggMachine) {
  'worklet';
  return m.state !== EggState.Dormant && m.state !== EggState.Charging;
}

/** Returns the same object when nothing changes, so callers can compare by identity. */
export function reduceEgg(m: EggMachine, e: EggEvent): EggMachine {
  'worklet';
  switch (e.type) {
    case 'seek':
      return machineAt(e.t);

    case 'tick': {
      if (m.state === EggState.Dormant && e.t >= TIMELINE.awakenStart) {
        return { state: EggState.Awakening, since: e.t, resume: EggState.Awakening };
      }
      if (m.state === EggState.Awakening && e.t >= TIMELINE.awakenEnd) {
        return { state: EggState.FullyAwakened, since: e.t, resume: EggState.Idle };
      }
      // Small epsilon: since + hold must count as elapsed despite float rounding.
      if (m.state === EggState.FullyAwakened && e.t - m.since >= TIMELINE.fullyAwakenedHold - 1e-6) {
        return { state: EggState.Idle, since: e.t, resume: EggState.Idle };
      }
      return m;
    }

    case 'pressStart': {
      if (m.state === EggState.Dormant || m.state === EggState.Charging) return m;
      const resume = m.state === EggState.Awakening ? EggState.Awakening : EggState.Idle;
      return { state: EggState.Charging, since: e.t, resume };
    }

    case 'pressEnd': {
      if (m.state !== EggState.Charging) return m;
      if (e.charge >= CHARGE_THRESHOLD) {
        return { state: EggState.FullyAwakened, since: e.t, resume: EggState.Idle };
      }
      return { state: m.resume, since: e.t, resume: m.resume };
    }
  }
  return m;
}

// ---------------------------------------------------------------------------
// Cinematic phases. Purely a function of timeline time, separate from the
// interactive egg state above, so sequencing can never conflict with input.
//   STORM → FLYING → IMPACT → RUNE_REVEAL → AWAKENING → IDLE
// ---------------------------------------------------------------------------
export const CinematicPhase = {
  Storm: 0,
  Flying: 1,
  Impact: 2,
  RuneReveal: 3,
  Awakening: 4,
  Idle: 5,
} as const;

export type CinematicPhaseCode = (typeof CinematicPhase)[keyof typeof CinematicPhase];

export const CINEMATIC_PHASE_LABELS: Record<CinematicPhaseCode, string> = {
  0: 'Storm',
  1: 'Flying',
  2: 'Impact',
  3: 'Rune reveal',
  4: 'Awakening',
  5: 'Idle',
};

export function cinematicPhase(t: number): CinematicPhaseCode {
  'worklet';
  if (t < TIMELINE.descentStart) return CinematicPhase.Storm;
  if (t < TIMELINE.impact) return CinematicPhase.Flying;
  if (t < TIMELINE.runeRevealStart) return CinematicPhase.Impact;
  if (t < TIMELINE.runeRevealEnd) return CinematicPhase.RuneReveal;
  if (t < TIMELINE.awakenEnd) return CinematicPhase.Awakening;
  return CinematicPhase.Idle;
}
