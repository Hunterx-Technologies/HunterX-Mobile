import React, { memo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { HunterSwitch } from '@/components/profile/HunterSwitch';
import { fontFamilies } from '@/theme/typography';

import { QUALITY_PRESETS, TIMELINE, type LabSettings, type QualityMode } from './constants';
import { CINEMATIC_PHASE_LABELS, EGG_STATE_LABELS, cinematicPhase, type EggStateCode } from './eggStateMachine';
import type { DragonEggStats, LabStage } from './DragonEggScene';
import { HATCH, HATCH_STATE_IDS, type HatchStateCode } from './hatchStateMachine';

const ORANGE = '#FE5B01';
const PURPLE = '#9D4EDD';

const SPEEDS = [0.25, 0.5, 1, 1.5, 2];
const GLOWS = [0.5, 0.75, 1, 1.25, 1.5];
const DENSITIES = [0.25, 0.5, 0.75, 1, 1.5];
const QUALITIES: QualityMode[] = ['performance', 'balanced', 'ultra'];
const STAGES: LabStage[] = [1, 2];

export interface DevControlActions {
  play: () => void;
  pause: () => void;
  replay: () => void;
  restart: () => void;
  triggerAwakening: () => void;
  triggerIdle: () => void;
  triggerPulse: () => void;
  triggerShockwave: () => void;
  setStage: (stage: LabStage) => void;
  playEvolution: () => void;
  replayHatching: () => void;
  playIdle: () => void;
  resetToEgg: () => void;
}

interface Props {
  settings: LabSettings;
  onChange: (patch: Partial<LabSettings>) => void;
  actions: DevControlActions;
  eggState: EggStateCode;
  stage: LabStage;
  hatchState: HatchStateCode;
  stats: DragonEggStats;
  isPlaying: boolean;
  reducedMotion: boolean;
}

export const DevControlPanel = memo(function DevControlPanel({
  settings,
  onChange,
  actions,
  eggState,
  stage,
  hatchState,
  stats,
  isPlaying,
  reducedMotion,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const fpsColor = stats.fps >= 55 ? '#3DDC97' : stats.fps >= 40 ? ORANGE : '#F12730';
  const inCinematic = stats.time < TIMELINE.cinematicEnd;

  return (
    <View style={styles.panel}>
      {/* Status strip — always visible */}
      <View style={styles.statusRow}>
        {stage === 1 ? (
          <Stat label="STATE" value={EGG_STATE_LABELS[eggState]} color={ORANGE} wide />
        ) : (
          <Stat label="STATE" value={HATCH_STATE_IDS[hatchState]} color={ORANGE} wide />
        )}
        <Stat label="FPS" value={stats.fps ? String(stats.fps) : '—'} color={fpsColor} />
        <Stat label="QUALITY" value={QUALITY_PRESETS[settings.quality].label} />
        {stage === 1 ? (
          <Stat
            label={inCinematic ? `PHASE · ${stats.time.toFixed(1)}s` : 'PHASE · LOOP'}
            value={CINEMATIC_PHASE_LABELS[cinematicPhase(stats.time)]}
          />
        ) : (
          <Stat
            label={stats.hatchT < 0 ? 'STAGE 2 · EGG' : stats.hatchT < HATCH.settleEnd ? `HATCH · ${stats.hatchT.toFixed(1)}s` : 'HATCH · LOOP'}
            value="Hatchling"
          />
        )}
      </View>

      <View style={styles.transportRow}>
        <IconButton
          icon={isPlaying ? 'pause' : 'play'}
          label={isPlaying ? 'Pause' : 'Play'}
          onPress={isPlaying ? actions.pause : actions.play}
          primary
        />
        <IconButton icon="play-back" label="Replay" onPress={actions.replay} />
        <IconButton icon="refresh" label="Restart" onPress={actions.restart} />
        <IconButton
          icon={expanded ? 'chevron-down' : 'options-outline'}
          label={expanded ? 'Hide' : 'Controls'}
          onPress={() => setExpanded((v) => !v)}
        />
      </View>

      {expanded && (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <Section title="EVOLUTION STAGE">
            <Segmented
              options={STAGES}
              value={stage}
              format={(v) => (v === 1 ? 'Stage 1 · Void Egg' : 'Stage 2 · Hatchling')}
              onSelect={actions.setStage}
            />
            <View style={styles.chipWrap}>
              <ActionChip icon="sparkles-outline" label="Play Evolution" onPress={actions.playEvolution} />
              <ActionChip icon="refresh-outline" label="Replay Hatching" onPress={actions.replayHatching} />
              <ActionChip icon="infinite-outline" label="Idle Only" onPress={actions.playIdle} />
              <ActionChip icon="egg-outline" label="Reset to Egg" onPress={actions.resetToEgg} />
            </View>
          </Section>

          <Section title="STAGE 1 TRIGGERS">
            <View style={styles.chipWrap}>
              <ActionChip icon="sunny-outline" label="Awakening" onPress={actions.triggerAwakening} />
              <ActionChip icon="infinite-outline" label="Idle" onPress={actions.triggerIdle} />
              <ActionChip icon="flash-outline" label="Energy pulse" onPress={actions.triggerPulse} />
              <ActionChip icon="radio-outline" label="Shockwave" onPress={actions.triggerShockwave} />
            </View>
          </Section>

          <Section title="LAYERS">
            <ToggleRow label="Particles" value={settings.particles} onChange={(v) => onChange({ particles: v })} />
            <ToggleRow label="Smoke" value={settings.smoke} onChange={(v) => onChange({ smoke: v })} />
            <ToggleRow label="Rune rotation" value={settings.runeRotation} onChange={(v) => onChange({ runeRotation: v })} />
            <ToggleRow label="Sound effects" value={settings.sound} onChange={(v) => onChange({ sound: v })} />
          </Section>

          <Section title="ANIMATION SPEED">
            <Segmented options={SPEEDS} value={settings.speed} format={(v) => `${v}x`} onSelect={(v) => onChange({ speed: v })} />
          </Section>
          <Section title="GLOW INTENSITY">
            <Segmented options={GLOWS} value={settings.glow} format={(v) => `${Math.round(v * 100)}%`} onSelect={(v) => onChange({ glow: v })} />
          </Section>
          <Section title="PARTICLE DENSITY">
            <Segmented options={DENSITIES} value={settings.density} format={(v) => `${Math.round(v * 100)}%`} onSelect={(v) => onChange({ density: v })} />
          </Section>
          <Section title="QUALITY MODE">
            <Segmented
              options={QUALITIES}
              value={settings.quality}
              format={(q) => QUALITY_PRESETS[q].label}
              onSelect={(q) => onChange({ quality: q })}
            />
          </Section>

          <Text style={styles.footnote}>
            Tap the egg for an energy pulse. Hold to charge, release above 65% to fully awaken.
            {reducedMotion ? '\nReduce Motion is on: shake, flashes and particles are toned down.' : ''}
          </Text>
        </ScrollView>
      )}
    </View>
  );
});

function Stat({ label, value, color, wide }: { label: string; value: string; color?: string; wide?: boolean }) {
  return (
    <View style={[styles.stat, wide && styles.statWide]}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, color ? { color } : null]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function IconButton({
  icon,
  label,
  onPress,
  primary,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  primary?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.iconBtn, primary && styles.iconBtnPrimary, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={17} color={primary ? '#FFFFFF' : '#E4E4E7'} />
      <Text style={[styles.iconBtnLabel, primary && styles.iconBtnLabelPrimary]}>{label}</Text>
    </Pressable>
  );
}

function ActionChip({ icon, label, onPress }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
      <Ionicons name={icon} size={15} color={PURPLE} />
      <Text style={styles.chipLabel}>{label}</Text>
    </Pressable>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function ToggleRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.toggleRow}>
      <Text style={styles.toggleLabel}>{label}</Text>
      <HunterSwitch value={value} onValueChange={onChange} />
    </View>
  );
}

function Segmented<T extends string | number>({
  options,
  value,
  format,
  onSelect,
}: {
  options: T[];
  value: T;
  format: (v: T) => string;
  onSelect: (v: T) => void;
}) {
  return (
    <View style={styles.segmented}>
      {options.map((o) => {
        const active = o === value;
        return (
          <Pressable
            key={String(o)}
            onPress={() => onSelect(o)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={[styles.segment, active && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{format(o)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: '#0D1114',
    borderTopWidth: 1,
    borderTopColor: '#1C232A',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
  },
  statusRow: {
    flexDirection: 'row',
    gap: 8,
  },
  stat: {
    flex: 1,
    minWidth: 0,
  },
  statWide: {
    flex: 1.6,
  },
  statLabel: {
    fontFamily: fontFamilies.semiBold,
    fontSize: 9.5,
    letterSpacing: 1,
    color: '#71717A',
  },
  statValue: {
    fontFamily: fontFamilies.bold,
    fontSize: 13,
    color: '#F4F5F6',
    marginTop: 2,
  },
  transportRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  iconBtn: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#161618',
    borderWidth: 1,
    borderColor: '#1C232A',
  },
  iconBtnPrimary: {
    backgroundColor: ORANGE,
    borderColor: ORANGE,
  },
  iconBtnLabel: {
    fontFamily: fontFamilies.semiBold,
    fontSize: 12,
    color: '#E4E4E7',
  },
  iconBtnLabelPrimary: {
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.7,
  },
  scroll: {
    maxHeight: 300,
    marginTop: 10,
  },
  scrollContent: {
    paddingBottom: 8,
    gap: 14,
  },
  section: {
    gap: 8,
  },
  sectionTitle: {
    fontFamily: fontFamilies.semiBold,
    fontSize: 10.5,
    letterSpacing: 1.2,
    color: '#8D98A3',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(157, 78, 221, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(157, 78, 221, 0.35)',
  },
  chipLabel: {
    fontFamily: fontFamilies.semiBold,
    fontSize: 12.5,
    color: '#E4E4E7',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 36,
  },
  toggleLabel: {
    fontFamily: fontFamilies.medium,
    fontSize: 14,
    color: '#F4F5F6',
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: '#020203',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1C232A',
    padding: 3,
  },
  segment: {
    flex: 1,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: {
    backgroundColor: '#18090A',
    borderWidth: 1,
    borderColor: 'rgba(254, 91, 1, 0.65)',
  },
  segmentText: {
    fontFamily: fontFamilies.semiBold,
    fontSize: 12,
    color: '#8D98A3',
  },
  segmentTextActive: {
    color: ORANGE,
  },
  footnote: {
    fontFamily: fontFamilies.regular,
    fontSize: 12,
    lineHeight: 17,
    color: '#71717A',
  },
});
