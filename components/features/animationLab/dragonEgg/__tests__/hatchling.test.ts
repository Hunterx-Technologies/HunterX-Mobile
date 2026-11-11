import { HATCH, HatchState, hatchStateAt, hatchTimeFor } from '../hatchStateMachine';
import { idleLife, sampleRig } from '../hatchling';

describe('Stage 2 hatch state machine', () => {
  it('runs EGG_IDLE → EGG_AWAKENING → SHELL_BREAKING → DRAGON_EMERGING → DRAGON_REVEAL → SHELL_CLEANUP → DRAGON_IDLE', () => {
    const seq = [-1, 0, 1.9, 2, 3.9, 4, 6.4, 6.5, 7.9, 8, 8.9, 9, 600].map(hatchStateAt);
    expect(seq).toEqual([
      HatchState.EggIdle,
      HatchState.EggAwakening,
      HatchState.EggAwakening,
      HatchState.ShellBreaking,
      HatchState.ShellBreaking,
      HatchState.DragonEmerging,
      HatchState.DragonEmerging,
      HatchState.DragonReveal,
      HatchState.DragonReveal,
      HatchState.ShellCleanup,
      HatchState.ShellCleanup,
      HatchState.DragonIdle,
      HatchState.DragonIdle,
    ]);
  });

  it('the shell is completely gone before DRAGON_IDLE begins', () => {
    expect(HATCH.shellGone).toBeLessThan(HATCH.cleanupEnd);
    expect(hatchStateAt(HATCH.shellGone)).toBe(HatchState.ShellCleanup);
  });

  it('every action jumps the clock to a fixed point (deterministic, interrupt-safe)', () => {
    expect(hatchTimeFor('playEvolution')).toBe(0);
    expect(hatchTimeFor('replayHatching')).toBe(0);
    expect(hatchTimeFor('playIdle')).toBe(HATCH.settleEnd);
    expect(hatchTimeFor('resetToEgg')).toBe(-1);
    expect(hatchStateAt(hatchTimeFor('resetToEgg'))).toBe(HatchState.EggIdle);
  });
});

describe('Shadow Hatchling rig', () => {
  it('idle life is continuous: no frame-to-frame jumps over 10 minutes', () => {
    const dt = 1 / 60;
    let prev = idleLife(0);
    for (let t = dt; t < 600; t += dt) {
      const cur = idleLife(t);
      for (const k of Object.keys(cur) as (keyof typeof cur)[]) {
        expect(Math.abs(cur[k] - prev[k])).toBeLessThan(0.35);
      }
      prev = cur;
    }
  });

  it('the whole performance is continuous (no teleporting), from the shell to the idle', () => {
    const dt = 1 / 60;
    let prev = sampleRig(4.05);
    for (let t = 4.05 + dt; t < 40; t += dt) {
      const cur = sampleRig(t);
      // The fastest real motion (hopping down off the shell rim) is ~2.6 DU/frame.
      expect(Math.hypot(cur.cx - prev.cx, cur.cy - prev.cy)).toBeLessThan(4);
      expect(Math.hypot(cur.headX - prev.headX, cur.headY - prev.headY)).toBeLessThan(5);
      prev = cur;
    }
  });

  it('every foot reaches its planted target from the reveal pose onward (no stretched legs)', () => {
    for (let t = 7.3; t < 60; t += 0.02) expect(sampleRig(t).reachErr).toBeLessThan(0.05);
  });

  it('stays in place while idling: no drift, feet planted and reachable', () => {
    const start = sampleRig(HATCH.settleEnd);
    for (let t = HATCH.settleEnd; t < 900; t += 0.37) {
      const s = sampleRig(t);
      expect(Math.abs(s.cx - start.cx)).toBeLessThan(1.5);
      expect(Math.abs(s.cy - start.cy)).toBeLessThan(1.5);
      expect(s.feet).toEqual(start.feet);
      expect(s.reachErr).toBeLessThan(0.05);
    }
  });

  it('chest breathes on a 3–4 s cycle', () => {
    const samples = Array.from({ length: 361 }, (_, i) => idleLife(20 + i / 100).breath);
    expect(Math.max(...samples)).toBeGreaterThan(0.95);
    expect(Math.min(...samples)).toBeLessThan(0.05);
  });
});
