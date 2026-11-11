import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import * as Device from 'expo-device';
import * as Haptics from 'expo-haptics';
import { useReducedMotion } from 'react-native-reanimated';

import { Screen } from '@/components/common/Screen';
import { DevHeader } from '@/components/dev/DevPage';
import { DEV_TOOLS_ENABLED } from '@/config/devTools';
import { fontFamilies } from '@/theme/typography';
import { DEFAULT_SETTINGS, type LabSettings, type QualityMode } from '@/components/features/animationLab/dragonEgg/constants';
import { DevControlPanel } from '@/components/features/animationLab/dragonEgg/DevControlPanel';
import {
  DragonEggViewport,
  useDragonEggController,
  type EggCue,
} from '@/components/features/animationLab/dragonEgg/DragonEggScene';
import { EggState } from '@/components/features/animationLab/dragonEgg/eggStateMachine';
import { useEggAudio } from '@/components/features/animationLab/dragonEgg/useEggAudio';

/** Starting quality from device capability: low-memory phones get Performance. */
function defaultQuality(): QualityMode {
  const memGb = (Device.totalMemory ?? 0) / 1024 ** 3;
  if (memGb > 0 && memGb < 4) return 'performance';
  if (Platform.OS === 'ios' && memGb >= 6) return 'ultra';
  return 'balanced';
}

function initialSettings(): LabSettings {
  return { ...DEFAULT_SETTINGS, quality: defaultQuality() };
}

export default function DragonEggAwakeningScreen() {
  if (!DEV_TOOLS_ENABLED) return <Redirect href="/" />;
  if (Platform.OS === 'web') return <WebNotice />;
  return <DragonEggLab />;
}

function DragonEggLab() {
  const reducedMotion = useReducedMotion();
  const [settings, setSettings] = useState<LabSettings>(initialSettings);
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setForeground(s === 'active'));
    return () => sub.remove();
  }, []);
  const active = focused && foreground;

  // Reduce Motion also thins out particles.
  const effective = useMemo(
    () => (reducedMotion ? { ...settings, density: settings.density * 0.5 } : settings),
    [settings, reducedMotion]
  );

  const [landed, setLanded] = useState(false);
  const playCue = useEggAudio(settings.sound, active, landed);

  const onCue = useCallback(
    (cue: EggCue) => {
      playCue(cue);
      if (cue === 'impact') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
      else if (cue === 'tap') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      else if (cue === 'chargeStart') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      else if (cue === 'burst') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      else if (cue === 'crack') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      else if (cue === 'shellBreak') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    },
    [playCue]
  );

  const controller = useDragonEggController({ settings: effective, reducedMotion, active, onCue });
  const { eggState, stage, hatchState, stats, isPlaying, actions, gesture, shared } = controller;

  // Opened from Animation Lab → Shadow Hatchling: go straight into Stage 2 and
  // play the evolution once.
  const params = useLocalSearchParams<{ stage?: string }>();
  const openedAsStage2 = useRef(false);
  useEffect(() => {
    if (params.stage === '2' && !openedAsStage2.current) {
      openedAsStage2.current = true;
      actions.playEvolution();
    }
  }, [params.stage, actions]);

  useEffect(() => {
    setLanded(eggState !== EggState.Dormant);
  }, [eggState]);

  const patch = useCallback((p: Partial<LabSettings>) => setSettings((s) => ({ ...s, ...p })), []);

  const panelActions = useMemo(
    () => ({
      ...actions,
      restart: () => {
        setSettings(initialSettings());
        actions.replayStage1();
      },
    }),
    [actions]
  );

  return (
    <Screen style={styles.screen}>
      <StatusBar style="light" />
      <DevHeader title={stage === 2 ? 'Shadow Hatchling' : 'Dragon Egg Awakening'} />
      <DragonEggViewport
        shared={shared}
        quality={settings.quality}
        gesture={gesture}
        onAccessibilityTap={actions.accessibilityTap}
      />
      <DevControlPanel
        settings={settings}
        onChange={patch}
        actions={panelActions}
        eggState={eggState}
        stage={stage}
        hatchState={hatchState}
        stats={stats}
        isPlaying={isPlaying}
        reducedMotion={reducedMotion}
      />
    </Screen>
  );
}

function WebNotice() {
  return (
    <Screen style={styles.screen}>
      <DevHeader title="Dragon Egg Awakening" />
      <View style={styles.notice}>
        <Text style={styles.noticeText}>
          This scene renders with GPU shaders through react-native-skia, which this web build doesn&apos;t load.
          Open it in the iOS or Android app.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#020203',
  },
  notice: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  noticeText: {
    fontFamily: fontFamilies.regular,
    fontSize: 14,
    lineHeight: 21,
    color: '#8D98A3',
    textAlign: 'center',
  },
});
