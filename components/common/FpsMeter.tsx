import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { runOnJS, useFrameCallback } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Test-only frame rate meter, shown when the build has EXPO_PUBLIC_FPS_METER=true.
 *
 *   UI  — frames the UI thread drew per second (animations, scrolling).
 *   JS  — frames the JS thread got through (taps, state updates, timers).
 *
 * In these builds the app tour also plays on every cold start, so it can be
 * tested repeatedly. The meter keeps the UI thread drawing every frame, so
 * idle numbers read slightly worse than real.
 */
export const FPS_METER_ENABLED = process.env.EXPO_PUBLIC_FPS_METER === 'true';

type Stats = { ui: number; js: number };

const SAMPLE_MS = 500;

export function FpsMeter() {
  return FPS_METER_ENABLED ? <Meter /> : null;
}

function Meter() {
  const insets = useSafeAreaInsets();
  const [stats, setStats] = useState<Stats>({ ui: 0, js: 0 });
  const uiRef = useRef(0);

  // UI thread: count frames, report every SAMPLE_MS.
  const report = (fps: number) => {
    uiRef.current = fps;
  };
  useFrameCallback((info) => {
    'worklet';
    const g = globalThis as unknown as { __fps?: { start: number; frames: number } };
    const now = info.timestamp;
    if (!g.__fps) g.__fps = { start: now, frames: 0 };
    const s = g.__fps;
    s.frames += 1;
    const elapsed = now - s.start;
    if (elapsed >= SAMPLE_MS) {
      runOnJS(report)(Math.round((s.frames * 1000) / elapsed));
      s.start = now;
      s.frames = 0;
    }
  });

  // JS thread: requestAnimationFrame only fires when JS is free.
  useEffect(() => {
    let raf = 0;
    let frames = 0;
    let start = performance.now();
    const tick = () => {
      frames += 1;
      const now = performance.now();
      if (now - start >= SAMPLE_MS) {
        const js = Math.round((frames * 1000) / (now - start));
        setStats({ ui: uiRef.current, js });
        frames = 0;
        start = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <View pointerEvents="none" style={[styles.box, { top: insets.top + 4 }]}>
      <Text style={[styles.text, { color: color(stats.ui) }]}>UI {stats.ui}</Text>
      <Text style={[styles.text, { color: color(stats.js) }]}>JS {stats.js}</Text>
    </View>
  );
}

const color = (fps: number) => (fps >= 55 ? '#4ADE80' : fps >= 40 ? '#FACC15' : '#F87171');

const styles = StyleSheet.create({
  box: {
    position: 'absolute',
    right: 6,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.7)',
    flexDirection: 'row',
    gap: 6,
  },
  text: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
