import { CHARGE_THRESHOLD, TIMELINE } from '../constants';
import { CinematicPhase, EggState, canTap, cinematicPhase, machineAt, reduceEgg, type EggMachine } from '../eggStateMachine';
import { heartbeat } from '../math';

const tick = (m: EggMachine, t: number) => reduceEgg(m, { type: 'tick', t });

describe('egg state machine', () => {
  it('follows the cinematic timeline: Dormant → Awakening → Fully Awakened → Idle', () => {
    let m = machineAt(0);
    expect(m.state).toBe(EggState.Dormant);
    m = tick(m, 5.9);
    expect(m.state).toBe(EggState.Dormant);
    m = tick(m, TIMELINE.awakenStart);
    expect(m.state).toBe(EggState.Awakening);
    m = tick(m, TIMELINE.awakenEnd);
    expect(m.state).toBe(EggState.FullyAwakened);
    m = tick(m, TIMELINE.awakenEnd + TIMELINE.fullyAwakenedHold - 0.01);
    expect(m.state).toBe(EggState.FullyAwakened);
    m = tick(m, TIMELINE.awakenEnd + TIMELINE.fullyAwakenedHold);
    expect(m.state).toBe(EggState.Idle);
    // Idle is terminal for ticks.
    expect(tick(m, 500)).toBe(m);
  });

  it('returns the same object when nothing changes', () => {
    const m = machineAt(13);
    expect(tick(m, 14)).toBe(m);
    expect(reduceEgg(m, { type: 'pressEnd', t: 14, charge: 1 })).toBe(m);
  });

  it('ignores long presses and taps before the egg lands', () => {
    const m = machineAt(3);
    expect(reduceEgg(m, { type: 'pressStart', t: 3 })).toBe(m);
    expect(canTap(m)).toBe(false);
  });

  it('a strong release fully awakens the egg, then settles to Idle', () => {
    let m = machineAt(20);
    m = reduceEgg(m, { type: 'pressStart', t: 20 });
    expect(m.state).toBe(EggState.Charging);
    expect(canTap(m)).toBe(false);
    // Ticks never interrupt charging.
    expect(tick(m, 40)).toBe(m);
    m = reduceEgg(m, { type: 'pressEnd', t: 21, charge: CHARGE_THRESHOLD });
    expect(m.state).toBe(EggState.FullyAwakened);
    m = tick(m, 21 + TIMELINE.fullyAwakenedHold);
    expect(m.state).toBe(EggState.Idle);
  });

  it('a weak release returns to the state it came from', () => {
    let m = machineAt(7); // Awakening
    m = reduceEgg(m, { type: 'pressStart', t: 7 });
    m = reduceEgg(m, { type: 'pressEnd', t: 7.5, charge: 0.2 });
    expect(m.state).toBe(EggState.Awakening);

    let idle = machineAt(20);
    idle = reduceEgg(idle, { type: 'pressStart', t: 20 });
    idle = reduceEgg(idle, { type: 'pressEnd', t: 20.3, charge: CHARGE_THRESHOLD - 0.01 });
    expect(idle.state).toBe(EggState.Idle);
  });

  it('a second press while charging is ignored', () => {
    const m = reduceEgg(machineAt(20), { type: 'pressStart', t: 20 });
    expect(reduceEgg(m, { type: 'pressStart', t: 20.5 })).toBe(m);
  });

  it('seek lands in the timeline state for that time, even mid-charge', () => {
    const charging = reduceEgg(machineAt(20), { type: 'pressStart', t: 20 });
    expect(reduceEgg(charging, { type: 'seek', t: 0 }).state).toBe(EggState.Dormant);
    expect(reduceEgg(charging, { type: 'seek', t: TIMELINE.awakenStart }).state).toBe(EggState.Awakening);
    expect(reduceEgg(charging, { type: 'seek', t: TIMELINE.cinematicEnd }).state).toBe(EggState.Idle);
  });
});

describe('idle heartbeat loop', () => {
  it('is continuous across the cycle wrap (no visible jump)', () => {
    const p = TIMELINE.heartbeatPeriod;
    for (let k = 1; k < 50; k++) {
      const before = heartbeat(k * p - 1e-4, p);
      const after = heartbeat(k * p + 1e-4, p);
      expect(Math.abs(before - after)).toBeLessThan(1e-3);
    }
  });
});

describe('cinematic phases', () => {
  it('runs FLYING → IMPACT → RUNE_REVEAL → AWAKENING → IDLE, with the rune reveal strictly after impact', () => {
    expect(cinematicPhase(1)).toBe(CinematicPhase.Storm);
    expect(cinematicPhase(TIMELINE.descentStart)).toBe(CinematicPhase.Flying);
    expect(cinematicPhase(TIMELINE.impact - 0.01)).toBe(CinematicPhase.Flying);
    expect(cinematicPhase(TIMELINE.impact)).toBe(CinematicPhase.Impact);
    expect(cinematicPhase(TIMELINE.runeRevealStart)).toBe(CinematicPhase.RuneReveal);
    expect(cinematicPhase(TIMELINE.awakenStart)).toBe(CinematicPhase.Awakening);
    expect(cinematicPhase(TIMELINE.awakenEnd)).toBe(CinematicPhase.Idle);
    expect(TIMELINE.runeRevealStart).toBeGreaterThan(TIMELINE.impact);
  });
});
