import React, { useCallback } from 'react';
import { StyleSheet, View, Dimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, {
  Defs,
  RadialGradient,
  LinearGradient as SvgGradient,
  Stop,
  Circle,
  Path,
} from 'react-native-svg';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import FontAwesome5 from '@expo/vector-icons/FontAwesome5';
import { useTutorialStore } from '@/store/useTutorialStore';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

// Scaled up proportions for high-impact mobile presentation
const GRAPHIC_WIDTH = Math.min(SCREEN_WIDTH - 32, 340);
const GRAPHIC_HEIGHT = 240;
const CENTER_X = GRAPHIC_WIDTH / 2;
const CENTER_Y = GRAPHIC_HEIGHT / 2;
const RX = Math.min(GRAPHIC_WIDTH * 0.32, 100);
const RY = 82;
const BADGE_SIZE = 46;
const BADGE_RADIUS = BADGE_SIZE / 2;
const TWO_PI = 2 * Math.PI;
const ORBIT_MS = 15000; // one full orbit
const DEG = Math.PI / 180;

/**
 * Four badges orbiting a pulsing heart. One shared angle runs on the UI
 * thread, and only transforms and opacity move, so nothing re-renders.
 * (It used to setState from a requestAnimationFrame loop: a full React
 * render and Fabric commit every frame, which never stopped, even behind
 * other tabs, and made every screen after Metrics lag on low-end phones.)
 *
 * The orbit runs only while this screen is focused (useFocusEffect reaches a
 * frozen tab, unlike useIsFocused) and rests under the app tour's dim.
 */
export function OrbitalHealthGraphic() {
  const angle = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  const touring = useTutorialStore((s) => s.active);

  useFocusEffect(
    useCallback(() => {
      if (reduceMotion || touring) return;
      // Finish the current lap from wherever it paused, then loop.
      angle.value = withSequence(
        withTiming(TWO_PI, { duration: ORBIT_MS * (1 - angle.value / TWO_PI), easing: Easing.linear }),
        withRepeat(
          withSequence(
            withTiming(0, { duration: 0 }),
            withTiming(TWO_PI, { duration: ORBIT_MS, easing: Easing.linear })
          ),
          -1,
          false
        )
      );
      return () => cancelAnimation(angle);
    }, [reduceMotion, touring, angle])
  );

  // Center heart breathing / pulse (4 beats per orbit)
  const heartStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + 0.08 * Math.sin(angle.value * 4) }],
  }));
  const heartRingStyle = useAnimatedStyle(() => ({
    opacity: 0.82 + 0.18 * Math.sin(angle.value * 4),
  }));

  return (
    <View style={[styles.container, { width: GRAPHIC_WIDTH, height: GRAPHIC_HEIGHT }]}>
      {/* Concentric Energy SVG Rings */}
      <Svg
        width={GRAPHIC_WIDTH}
        height={GRAPHIC_HEIGHT}
        viewBox={`0 0 ${GRAPHIC_WIDTH} ${GRAPHIC_HEIGHT}`}
        style={styles.svg}
      >
        <Defs>
          {/* Heart Core Radial Glow */}
          <RadialGradient id="heartCoreGlowLarge" cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor="#FF6B4A" stopOpacity="0.95" />
            <Stop offset="40%" stopColor="#E62E2E" stopOpacity="0.65" />
            <Stop offset="75%" stopColor="#5A0E14" stopOpacity="0.28" />
            <Stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </RadialGradient>

          {/* Center Heart Fill Gradient */}
          <SvgGradient id="heartFillGradLarge" x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0%" stopColor="#FFFFFF" />
            <Stop offset="50%" stopColor="#FFE0DB" />
            <Stop offset="100%" stopColor="#FF7A66" />
          </SvgGradient>

          {/* Ambient Orbital Atmosphere Glow */}
          <RadialGradient id="ambientOrbitGlowLarge" cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor="#C42028" stopOpacity="0.38" />
            <Stop offset="65%" stopColor="#300A10" stopOpacity="0.14" />
            <Stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </RadialGradient>
        </Defs>

        {/* Ambient background energy haze */}
        <Circle cx={CENTER_X} cy={CENTER_Y} r={120} fill="url(#ambientOrbitGlowLarge)" />

        {/* Outer Orbit Track Line */}
        <Circle
          cx={CENTER_X}
          cy={CENTER_Y}
          r={RX + 14}
          stroke="#38181E"
          strokeWidth="1.3"
          fill="none"
          opacity={0.65}
        />

        {/* Middle Main Orbit Track with glowing energy arc */}
        <Circle
          cx={CENTER_X}
          cy={CENTER_Y}
          r={RX}
          stroke="#551F26"
          strokeWidth="1.4"
          fill="none"
          opacity={0.75}
        />
        <Path
          d={`M ${CENTER_X - RX * 0.85} ${CENTER_Y + 30} Q ${CENTER_X} ${CENTER_Y + RY + 18} ${CENTER_X + RX * 0.85} ${CENTER_Y + 30}`}
          stroke="#FF5533"
          strokeWidth="1.8"
          strokeOpacity="0.5"
          fill="none"
        />

        {/* Inner Luminous Track */}
        <Circle
          cx={CENTER_X}
          cy={CENTER_Y}
          r={58}
          stroke="#8A2630"
          strokeWidth="1.5"
          fill="none"
          opacity={0.8}
        />

        {/* Inner Glowing Center Disc */}
        <Circle cx={CENTER_X} cy={CENTER_Y} r={42} fill="url(#heartCoreGlowLarge)" />
        <Circle cx={CENTER_X} cy={CENTER_Y} r={34} fill="#1C0609" />
      </Svg>

      {/* The disc's glowing rim, pulsing with the heart */}
      <Animated.View pointerEvents="none" style={[styles.heartRing, heartRingStyle]} />

      {/* Prominent Pulsing Center Heart */}
      <Animated.View style={[styles.centerHeartWrapper, heartStyle]}>
        <Svg width={36} height={34} viewBox="0 0 24 24">
          <Defs>
            <SvgGradient id="centerHeartFillGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor="#FFFFFF" />
              <Stop offset="50%" stopColor="#FFE0DB" />
              <Stop offset="100%" stopColor="#FF7A66" />
            </SvgGradient>
          </Defs>
          <Path
            d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
            fill="url(#centerHeartFillGrad)"
          />
        </Svg>
      </Animated.View>

      {/* 1. Orbiting Running Badge */}
      <OrbitBadge angle={angle} offset={310 * DEG}>
        <FontAwesome5 name="running" size={18} color="#FFFFFF" style={{ marginLeft: 2 }} />
      </OrbitBadge>

      {/* 2. Orbiting Bed / Sleep Badge */}
      <OrbitBadge angle={angle} offset={35 * DEG}>
        <Ionicons name="bed" size={19} color="#DCEBFF" />
      </OrbitBadge>

      {/* 3. Orbiting Fire / Flame Badge */}
      <OrbitBadge angle={angle} offset={135 * DEG}>
        <MaterialCommunityIcons name="fire" size={23} color="#FF6E2E" />
      </OrbitBadge>

      {/* 4. Orbiting Bar Chart / Stats Badge */}
      <OrbitBadge angle={angle} offset={215 * DEG}>
        <Ionicons name="stats-chart" size={18} color="#FFFFFF" />
      </OrbitBadge>
    </View>
  );
}

/** A badge riding the elliptical orbit, `offset` radians ahead of the angle. */
function OrbitBadge({
  angle,
  offset,
  children,
}: {
  angle: SharedValue<number>;
  offset: number;
  children: React.ReactNode;
}) {
  const style = useAnimatedStyle(() => {
    const a = angle.value + offset;
    return { transform: [{ translateX: RX * Math.cos(a) }, { translateY: RY * Math.sin(a) }] };
  });
  return <Animated.View style={[styles.orbitBadge, style]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginVertical: 10,
    position: 'relative',
  },
  svg: {
    position: 'absolute',
  },
  heartRing: {
    position: 'absolute',
    // Same circle as the old SVG stroke (r 34, centred on the line).
    top: CENTER_Y - 34.9,
    left: CENTER_X - 34.9,
    width: 69.8,
    height: 69.8,
    borderRadius: 34.9,
    borderWidth: 1.8,
    borderColor: '#FF4A40',
  },
  centerHeartWrapper: {
    position: 'absolute',
    top: CENTER_Y - 32,
    left: CENTER_X - 32,
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#FF4D40',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.95,
    shadowRadius: 24,
    elevation: 10,
    zIndex: 5,
  },
  orbitBadge: {
    position: 'absolute',
    left: CENTER_X - BADGE_RADIUS,
    top: CENTER_Y - BADGE_RADIUS,
    width: BADGE_SIZE,
    height: BADGE_SIZE,
    borderRadius: BADGE_RADIUS,
    backgroundColor: '#1E171E',
    borderWidth: 1.4,
    borderColor: '#4A2832',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.6,
    shadowRadius: 8,
    elevation: 5,
    zIndex: 6,
  },
});
