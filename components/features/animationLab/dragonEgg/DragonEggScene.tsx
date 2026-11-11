import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Canvas, Picture, createPicture } from '@shopify/react-native-skia';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  runOnJS,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';

import {
  CHARGE_TIME,
  TAP_DEBOUNCE,
  TAP_SLOTS,
  TIMELINE,
  type LabSettings,
  type QualityMode,
} from './constants';
import { EggState, canTap, machineAt, reduceEgg, type EggMachine, type EggStateCode } from './eggStateMachine';
import { idleVoiceCue } from './hatchling';
import { HATCH, HatchState, hatchStateAt, hatchTimeFor, type HatchAction, type HatchStateCode } from './hatchStateMachine';
import { fract } from './math';
import { activeStrike, drawScene, hitTestEgg, type SceneResources } from './renderFrame';
import { getSceneResources } from './sceneResources';

export type EggCue =
  | 'thunder'
  | 'whoosh'
  | 'impact'
  | 'awaken'
  | 'heartbeat'
  | 'tap'
  | 'chargeStart'
  | 'chargeEnd'
  | 'burst'
  | 'shockwave'
  | 'crack'
  | 'shellBreak'
  | 'eyes'
  | 'wings'
  | 'growlEmerge'
  | 'vocal'
  | 'breath'
  | 'growl'
  | 'chirp'
  | 'snort'
  | 'dissolve';

/** Stage 2 sound cues on the hatch clock, locked to the animation's own events. */
const HATCH_CUES: { t: number; cue: EggCue }[] = [
  { t: 0.05, cue: 'awaken' },
  { t: 0.6, cue: 'heartbeat' },
  { t: 1.1, cue: 'heartbeat' },
  { t: 1.7, cue: 'heartbeat' },
  { t: 2.3, cue: 'crack' },
  { t: 2.9, cue: 'crack' },
  { t: 3.4, cue: 'crack' },
  { t: 3.8, cue: 'crack' },
  { t: 4.0, cue: 'shellBreak' },
  { t: 4.55, cue: 'growlEmerge' },
  { t: 5.35, cue: 'vocal' },
  { t: 5.9, cue: 'breath' },
  { t: 6.95, cue: 'dissolve' },
  { t: 7.0, cue: 'wings' },
  { t: 7.42, cue: 'vocal' },
];

/** Timeline-locked sound cues (scene seconds). */
const TIMED_CUES: { t: number; cue: EggCue }[] = [
  { t: 1.98, cue: 'whoosh' },
  { t: TIMELINE.impact, cue: 'impact' },
  { t: TIMELINE.awakenStart + 0.05, cue: 'awaken' },
];

interface RuntimeSettings {
  speed: number;
  glow: number;
  density: number;
  particles: boolean;
  smoke: boolean;
  runeRotation: boolean;
  reducedMotion: boolean;
}

export interface DragonEggStats {
  fps: number;
  time: number;
  /** Stage 2 hatch clock (< 0 while the egg waits). */
  hatchT: number;
}

export type LabStage = 1 | 2;

interface ControllerOptions {
  settings: LabSettings;
  reducedMotion: boolean;
  /** False while the screen is unfocused: the frame loop stops entirely. */
  active: boolean;
  onCue: (cue: EggCue) => void;
}

/**
 * Owns all animation state as shared values on the UI thread. React only hears
 * about state changes and twice-a-second stats, so the scene never re-renders
 * during playback.
 */
export function useDragonEggController({ settings, reducedMotion, active, onCue }: ControllerOptions) {
  const time = useSharedValue(0);
  const playing = useSharedValue(true);
  const machine = useSharedValue<EggMachine>(machineAt(0));
  const charge = useSharedValue(0);
  const taps = useSharedValue<number[]>(new Array(TAP_SLOTS).fill(-99));
  const tapCursor = useSharedValue(0);
  const lastTap = useSharedValue(-99);
  const burstT = useSharedValue(-99);
  const waveT = useSharedValue(-99);
  const runeAngle = useSharedValue(0);
  const size = useSharedValue({ w: 0, h: 0 });
  const rt = useSharedValue<RuntimeSettings>({
    speed: settings.speed,
    glow: settings.glow,
    density: settings.density,
    particles: settings.particles,
    smoke: settings.smoke,
    runeRotation: settings.runeRotation,
    reducedMotion,
  });
  const fpsAcc = useSharedValue({ frames: 0, time: 0 });
  const stage = useSharedValue<LabStage>(1);
  const hatchT = useSharedValue(-1);

  const [eggState, setEggState] = useState<EggStateCode>(EggState.Dormant);
  const [stats, setStats] = useState<DragonEggStats>({ fps: 0, time: 0, hatchT: -1 });
  const [stageState, setStageState] = useState<LabStage>(1);
  const [hatchState, setHatchState] = useState<HatchStateCode>(HatchState.EggIdle);
  const [isPlaying, setIsPlaying] = useState(true);

  // Guard JS callbacks scheduled from the UI thread after unmount.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const onCueRef = useRef(onCue);
  onCueRef.current = onCue;

  const emitState = useCallback((s: EggStateCode) => {
    if (mounted.current) setEggState(s);
  }, []);
  const emitStats = useCallback((fps: number, t: number, ht: number) => {
    if (mounted.current) setStats({ fps, time: t, hatchT: ht });
  }, []);
  const emitHatch = useCallback((s: HatchStateCode) => {
    if (mounted.current) setHatchState(s);
  }, []);
  const emitCue = useCallback((c: EggCue) => {
    if (mounted.current) onCueRef.current(c);
  }, []);

  useEffect(() => {
    rt.value = {
      speed: settings.speed,
      glow: settings.glow,
      density: settings.density,
      particles: settings.particles,
      smoke: settings.smoke,
      runeRotation: settings.runeRotation,
      reducedMotion,
    };
  }, [rt, settings.speed, settings.glow, settings.density, settings.particles, settings.smoke, settings.runeRotation, reducedMotion]);

  const frame = useFrameCallback((info) => {
    'worklet';
    const raw = (info.timeSincePreviousFrame ?? 16.7) / 1000;
    const acc = fpsAcc.value;
    const frames = acc.frames + 1;
    const elapsed = acc.time + raw;
    if (elapsed >= 0.5) {
      fpsAcc.value = { frames: 0, time: 0 };
      runOnJS(emitStats)(Math.round(frames / elapsed), time.value, hatchT.value);
    } else {
      fpsAcc.value = { frames, time: elapsed };
    }
    if (!playing.value) return;

    const s = rt.value;
    const dt = Math.min(raw, 0.05) * s.speed;
    const prev = time.value;
    const t = prev + dt;
    time.value = t;

    const m0 = machine.value;
    if (m0.state === EggState.Charging) charge.value = Math.min(1, charge.value + dt / CHARGE_TIME);
    else if (charge.value > 0) charge.value = Math.max(0, charge.value - dt * 2.5);

    if (s.runeRotation) {
      const boost = m0.state === EggState.FullyAwakened ? 0.6 : 0;
      runeAngle.value += dt * (0.32 + charge.value * 1.4 + boost);
    }

    const m = reduceEgg(m0, { type: 'tick', t });
    if (m !== m0) {
      machine.value = m;
      runOnJS(emitState)(m.state);
      if (m.state === EggState.FullyAwakened) runOnJS(emitCue)('burst');
    }

    for (let i = 0; i < TIMED_CUES.length; i++) {
      if (prev < TIMED_CUES[i].t && t >= TIMED_CUES[i].t) runOnJS(emitCue)(TIMED_CUES[i].cue);
    }
    // Stage 2 hatch clock runs alongside the scene clock (same speed and pause).
    if (stage.value === 2 && hatchT.value >= 0) {
      const h0 = hatchT.value;
      const h1 = h0 + dt;
      hatchT.value = h1;
      const s0 = hatchStateAt(h0);
      const s1 = hatchStateAt(h1);
      if (s0 !== s1) runOnJS(emitHatch)(s1);
      for (let i = 0; i < HATCH_CUES.length; i++) {
        if (h0 < HATCH_CUES[i].t && h1 >= HATCH_CUES[i].t) runOnJS(emitCue)(HATCH_CUES[i].cue);
      }
      if (h1 >= HATCH.cleanupEnd) {
        // Idle: a soft breath every other breathing cycle, plus the rare
        // growl / chirp / snort on the same schedule that opens the jaw.
        if (Math.floor(h1 / 7.2) > Math.floor(h0 / 7.2)) runOnJS(emitCue)('breath');
        const v = idleVoiceCue(h0, h1);
        if (v) runOnJS(emitCue)(v);
      }
    }

    const strike = activeStrike(t);
    if (strike.t > prev && strike.t <= t) runOnJS(emitCue)('thunder');
    if (t > TIMELINE.awakenStart + 0.5) {
      const p0 = fract(prev / TIMELINE.heartbeatPeriod);
      const p1 = fract(t / TIMELINE.heartbeatPeriod);
      if ((p0 < 0.16 && p1 >= 0.16) || (p1 < p0 && p1 >= 0.16)) runOnJS(emitCue)('heartbeat');
    }
  }, false);

  useEffect(() => {
    frame.setActive(active);
    return () => frame.setActive(false);
  }, [active, frame]);

  const seek = useCallback(
    (t: number) => {
      time.value = t;
      machine.value = machineAt(t);
      charge.value = 0;
      taps.value = new Array(TAP_SLOTS).fill(-99);
      burstT.value = -99;
      waveT.value = -99;
      lastTap.value = -99;
      setEggState(machine.value.state);
    },
    [time, machine, charge, taps, burstT, waveT, lastTap]
  );

  const setPlaying = useCallback(
    (p: boolean) => {
      playing.value = p;
      setIsPlaying(p);
    },
    [playing]
  );

  // ---- Interactions (all run on the UI thread) ----
  const doTap = useCallback(() => {
    'worklet';
    const t = time.value;
    if (!canTap(machine.value) || t - lastTap.value < TAP_DEBOUNCE) return;
    lastTap.value = t;
    const next = taps.value.slice();
    next[tapCursor.value] = t;
    tapCursor.value = (tapCursor.value + 1) % TAP_SLOTS;
    taps.value = next;
    runOnJS(emitCue)('tap');
  }, [time, machine, lastTap, taps, tapCursor, emitCue]);

  const pressStart = useCallback(() => {
    'worklet';
    const m = reduceEgg(machine.value, { type: 'pressStart', t: time.value });
    if (m !== machine.value) {
      machine.value = m;
      runOnJS(emitState)(m.state);
      runOnJS(emitCue)('chargeStart');
    }
  }, [machine, time, emitState, emitCue]);

  const pressEnd = useCallback(() => {
    'worklet';
    const m0 = machine.value;
    if (m0.state !== EggState.Charging) return;
    const t = time.value;
    const m = reduceEgg(m0, { type: 'pressEnd', t, charge: charge.value });
    machine.value = m;
    runOnJS(emitState)(m.state);
    runOnJS(emitCue)('chargeEnd');
    if (m.state === EggState.FullyAwakened) {
      burstT.value = t;
      runOnJS(emitCue)('burst');
    } else {
      // A weak release still lets the gathered energy out as a pulse.
      const next = taps.value.slice();
      next[tapCursor.value] = t;
      tapCursor.value = (tapCursor.value + 1) % TAP_SLOTS;
      taps.value = next;
    }
  }, [machine, time, charge, burstT, taps, tapCursor, emitState, emitCue]);

  const gesture = useMemo(() => {
    const hit = (x: number, y: number) => {
      'worklet';
      const { w, h } = size.value;
      // Stage 2: the egg stops taking taps once hatching has begun.
      if (stage.value === 2 && hatchT.value >= 0) return false;
      return hitTestEgg(x, y, time.value, w, h, rt.value.reducedMotion);
    };
    const tap = Gesture.Tap()
      .maxDuration(240)
      .onEnd((e, success) => {
        'worklet';
        if (success && hit(e.x, e.y)) doTap();
      });
    const longPress = Gesture.LongPress()
      .minDuration(240)
      .maxDistance(80)
      .onStart((e) => {
        'worklet';
        if (hit(e.x, e.y)) pressStart();
      })
      .onFinalize(() => {
        'worklet';
        pressEnd();
      });
    return Gesture.Race(longPress, tap);
  }, [size, time, rt, stage, hatchT, doTap, pressStart, pressEnd]);

  const pushPulse = useCallback(() => {
    const t = time.value;
    const next = taps.value.slice();
    next[tapCursor.value] = t;
    tapCursor.value = (tapCursor.value + 1) % TAP_SLOTS;
    taps.value = next;
    lastTap.value = t;
    onCueRef.current('tap');
  }, [time, taps, tapCursor, lastTap]);

  const setHatch = useCallback(
    (ht: number) => {
      hatchT.value = ht;
      setHatchState(hatchStateAt(ht));
    },
    [hatchT]
  );

  /** Stage 2 always starts from the settled Stage 1 scene: egg on the revealed rune circle. */
  const setStage = useCallback(
    (next: LabStage) => {
      stage.value = next;
      setStageState(next);
      setHatch(-1);
      if (next === 2 && time.value < TIMELINE.cinematicEnd) seek(TIMELINE.cinematicEnd);
    },
    [stage, time, seek, setHatch]
  );

  const hatch = useCallback(
    (action: HatchAction) => {
      if (stage.value !== 2) setStage(2);
      setHatch(hatchTimeFor(action));
      if (action !== 'resetToEgg') setPlaying(true);
    },
    [stage, setStage, setHatch, setPlaying]
  );

  const actions = useMemo(
    () => ({
      play: () => setPlaying(true),
      pause: () => setPlaying(false),
      /** Stage 1 replays the cinematic; Stage 2 replays the hatching. */
      replay: () => {
        if (stage.value === 2) {
          hatch('replayHatching');
          return;
        }
        seek(0);
        setPlaying(true);
      },
      /** Full reset to the Stage 1 cinematic. */
      replayStage1: () => {
        setStage(1);
        seek(0);
        setPlaying(true);
      },
      triggerAwakening: () => {
        setStage(1);
        seek(TIMELINE.awakenStart);
        setPlaying(true);
      },
      triggerIdle: () => {
        setStage(1);
        seek(TIMELINE.cinematicEnd);
        setPlaying(true);
      },
      /** Dev control: jumps to the landed egg first if it hasn't landed yet. */
      triggerPulse: () => {
        if (stage.value === 2 && hatchT.value >= 0) setStage(1);
        if (!canTap(machine.value)) seek(TIMELINE.cinematicEnd);
        pushPulse();
      },
      setStage,
      playEvolution: () => hatch('playEvolution'),
      replayHatching: () => hatch('replayHatching'),
      playIdle: () => hatch('playIdle'),
      resetToEgg: () => hatch('resetToEgg'),
      triggerShockwave: () => {
        waveT.value = time.value;
        onCueRef.current('shockwave');
      },
      /** Screen-reader activation behaves like a tap on the egg. */
      accessibilityTap: () => {
        if (canTap(machine.value)) pushPulse();
      },
    }),
    [seek, setPlaying, machine, time, waveT, pushPulse, stage, hatchT, hatch, setStage]
  );

  return {
    shared: { time, machine, charge, taps, burstT, waveT, runeAngle, size, rt, stage, hatchT },
    eggState,
    stage: stageState,
    hatchState,
    stats,
    isPlaying,
    actions,
    gesture,
  };
}

export type DragonEggShared = ReturnType<typeof useDragonEggController>['shared'];

interface ViewportProps {
  shared: DragonEggShared;
  quality: QualityMode;
  gesture: ReturnType<typeof Gesture.Race>;
  onAccessibilityTap: () => void;
}

/** The cinematic viewport. Memoised: it renders only on layout or quality change. */
export const DragonEggViewport = memo(function DragonEggViewport({ shared, quality, gesture, onAccessibilityTap }: ViewportProps) {
  const [layout, setLayout] = useState({ w: 0, h: 0 });
  const res = useMemo(() => getSceneResources(quality), [quality]);

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { width, height } = e.nativeEvent.layout;
      const w = Math.round(width);
      const h = Math.round(height);
      shared.size.value = { w, h };
      setLayout((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    },
    [shared.size]
  );

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={styles.viewport}
        onLayout={onLayout}
        accessible
        accessibilityRole="button"
        accessibilityLabel="Dragon egg"
        accessibilityHint="Tap to send an energy pulse. Touch and hold to charge, then release."
        onAccessibilityTap={onAccessibilityTap}
      >
        {layout.w > 0 && layout.h > 0 && <SceneCanvas res={res} w={layout.w} h={layout.h} shared={shared} />}
      </View>
    </GestureDetector>
  );
});

const SceneCanvas = memo(function SceneCanvas({
  res,
  w,
  h,
  shared,
}: {
  res: SceneResources;
  w: number;
  h: number;
  shared: DragonEggShared;
}) {
  const { time, machine, charge, taps, burstT, waveT, runeAngle, rt, stage, hatchT } = shared;
  const picture = useDerivedValue(() => {
    const m = machine.value;
    const s = rt.value;
    return createPicture(
      (canvas) => {
        drawScene(canvas, res, {
          w,
          h,
          t: time.value,
          state: m.state,
          stateSince: m.since,
          charge: charge.value,
          taps: taps.value,
          burstT: burstT.value,
          waveT: waveT.value,
          runeAngle: runeAngle.value,
          glow: s.glow,
          density: s.density,
          particles: s.particles,
          smoke: s.smoke,
          reducedMotion: s.reducedMotion,
          stage: stage.value,
          hatchT: hatchT.value,
        });
      },
      { width: w, height: h }
    );
  }, [res, w, h]);

  return (
    <Canvas style={StyleSheet.absoluteFill}>
      <Picture picture={picture as SharedValue<ReturnType<typeof createPicture>>} />
    </Canvas>
  );
});

const styles = StyleSheet.create({
  viewport: {
    flex: 1,
    backgroundColor: '#020203',
    overflow: 'hidden',
  },
});
