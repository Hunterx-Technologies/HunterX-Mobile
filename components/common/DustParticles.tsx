import React, { useCallback, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  makeMutable,
  useAnimatedStyle,
  useReducedMotion,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useTutorialStore } from '@/store/useTutorialStore';

type DustParticlesProps = {
  count?: number;
  color?: string;
};

type ParticleData = {
  xPct: number;
  startYPct: number;
  size: number;
  opacityVal: number;
  duration: number;
  swayAmount: number;
  initialProgress: number;
};

/**
 * Embers drifting up behind a hero. Runs on Reanimated's UI thread (opacity
 * and transform only, which take the synchronous props path), so nothing
 * ticks on the JS thread or commits to the shadow tree per frame.
 *
 * Started and stopped with useFocusEffect, not useIsFocused: a blurred tab is
 * frozen, so a useIsFocused re-render never commits there and the loops kept
 * running behind every other screen. useFocusEffect runs from navigation's
 * focus/blur listeners, which reach a frozen screen too.
 */
function DustParticlesComponent({ count = 20, color = '#FFFFFF' }: DustParticlesProps) {
  const reduceMotion = useReducedMotion();
  // Under the app tour's dim the embers are barely visible but still cost
  // every frame on low-end phones, so they rest while it runs.
  const touring = useTutorialStore((s) => s.active);

  const particles = useRef<ParticleData[]>(
    Array.from({ length: count }, () => ({
      xPct: Math.random() * 94 + 3, // 3% to 97% width
      startYPct: Math.random() * 80 + 10, // 10% to 90% height
      size: Math.random() * 3 + 1.5, // 1.5px to 4.5px
      opacityVal: Math.random() * 0.6 + 0.35, // 0.35 to 0.95 opacity
      duration: Math.random() * 3500 + 4000, // 4s to 7.5s loop duration
      swayAmount: (Math.random() - 0.5) * 35, // -17.5px to +17.5px horizontal sway
      initialProgress: Math.random(), // Already floating in air on mount!
    })),
  ).current;

  const progress = useRef(particles.map((p) => makeMutable(p.initialProgress))).current;

  useFocusEffect(
    useCallback(() => {
      if (reduceMotion || touring) return;
      progress.forEach((v, i) => {
        const duration = particles[i].duration;
        // Finish the current rise from wherever it paused, then loop 0 → 1.
        v.value = withSequence(
          withTiming(1, {
            duration: duration * (1 - v.value),
            easing: Easing.linear,
          }),
          withRepeat(
            withSequence(withTiming(0, { duration: 0 }), withTiming(1, { duration, easing: Easing.linear })),
            -1,
            false,
          ),
        );
      });
      return () => progress.forEach((v) => cancelAnimation(v));
    }, [reduceMotion, touring, progress, particles]),
  );

  return (
    <View style={styles.container} pointerEvents="none">
      {particles.map((p, index) => (
        <Particle key={index} p={p} progress={progress[index]} color={color} />
      ))}
    </View>
  );
}

const Particle = React.memo(function Particle({
  p,
  progress,
  color,
}: {
  p: ParticleData;
  progress: SharedValue<number>;
  color: string;
}) {
  const animatedStyle = useAnimatedStyle(() => {
    const t = progress.value;
    return {
      opacity: interpolate(t, [0, 0.2, 0.8, 1], [0, p.opacityVal, p.opacityVal * 0.8, 0]),
      transform: [
        { translateY: interpolate(t, [0, 1], [60, -250]) },
        { translateX: interpolate(t, [0, 0.5, 1], [0, p.swayAmount, 0]) },
      ],
    };
  });

  return (
    <Animated.View
      style={[
        styles.particle,
        {
          backgroundColor: color,
          shadowColor: color,
          left: `${p.xPct}%`,
          top: `${p.startYPct}%`,
          width: p.size,
          height: p.size,
          borderRadius: p.size / 2,
        },
        animatedStyle,
      ]}
    />
  );
});

export const DustParticles = React.memo(DustParticlesComponent);

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
  particle: {
    position: 'absolute',
    backgroundColor: '#FFFFFF',
    shadowColor: '#FFFFFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.95,
    shadowRadius: 4,
  },
});
