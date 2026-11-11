import { useCallback, useEffect } from 'react';
import { setAudioModeAsync, useAudioPlayer, type AudioPlayer } from 'expo-audio';

import type { EggCue } from './DragonEggScene';

// Original synthesised effects (scripts/dragon-egg/synth-audio.mjs).
const SRC = {
  thunder: require('../../../../HunterX_Assets/dragon_egg/audio/distant_thunder.m4a'),
  rumble: require('../../../../HunterX_Assets/dragon_egg/audio/ambient_rumble_loop.wav'),
  whoosh: require('../../../../HunterX_Assets/dragon_egg/audio/meteor_whoosh.m4a'),
  impact: require('../../../../HunterX_Assets/dragon_egg/audio/impact_explosion.m4a'),
  energy: require('../../../../HunterX_Assets/dragon_egg/audio/energy_activation.m4a'),
  heartbeat: require('../../../../HunterX_Assets/dragon_egg/audio/heartbeat.m4a'),
  embers: require('../../../../HunterX_Assets/dragon_egg/audio/ember_crackle_loop.wav'),
  charge: require('../../../../HunterX_Assets/dragon_egg/audio/energy_charge.m4a'),
  // Stage 2 — Shadow Hatchling.
  shellCrack: require('../../../../HunterX_Assets/dragon_egg/audio/shell_crack_small.m4a'),
  shellBreak: require('../../../../HunterX_Assets/dragon_egg/audio/shell_break_heavy.m4a'),
  growlEmerge: require('../../../../HunterX_Assets/dragon_egg/audio/dragon_growl_emerge.m4a'),
  vocal: require('../../../../HunterX_Assets/dragon_egg/audio/dragon_vocal.m4a'),
  growlIdle: require('../../../../HunterX_Assets/dragon_egg/audio/dragon_growl_idle.m4a'),
  chirp: require('../../../../HunterX_Assets/dragon_egg/audio/dragon_chirp.m4a'),
  snort: require('../../../../HunterX_Assets/dragon_egg/audio/dragon_snort.m4a'),
  breath: require('../../../../HunterX_Assets/dragon_egg/audio/dragon_breath.m4a'),
  wing: require('../../../../HunterX_Assets/dragon_egg/audio/wing_unfold.m4a'),
};

function fire(p: AudioPlayer, volume: number) {
  try {
    p.volume = volume;
    p.seekTo(0).catch(() => {});
    p.play();
  } catch {
    // A missing/unloaded player must never break the scene.
  }
}

function stop(p: AudioPlayer) {
  try {
    p.pause();
  } catch {}
}

/**
 * Sound for the Dragon Egg lab. `enabled` is the mute toggle; `active` is
 * screen focus (loops stop when the screen is left). `landed` starts the ember bed.
 */
export function useEggAudio(enabled: boolean, active: boolean, landed: boolean) {
  const thunder = useAudioPlayer(SRC.thunder);
  const rumble = useAudioPlayer(SRC.rumble);
  const whoosh = useAudioPlayer(SRC.whoosh);
  const impact = useAudioPlayer(SRC.impact);
  const energy = useAudioPlayer(SRC.energy);
  const heartbeat = useAudioPlayer(SRC.heartbeat);
  const embers = useAudioPlayer(SRC.embers);
  const charge = useAudioPlayer(SRC.charge);
  const shellCrack = useAudioPlayer(SRC.shellCrack);
  const shellBreak = useAudioPlayer(SRC.shellBreak);
  const growlEmerge = useAudioPlayer(SRC.growlEmerge);
  const vocal = useAudioPlayer(SRC.vocal);
  const growlIdle = useAudioPlayer(SRC.growlIdle);
  const chirp = useAudioPlayer(SRC.chirp);
  const snort = useAudioPlayer(SRC.snort);
  const breath = useAudioPlayer(SRC.breath);
  const wing = useAudioPlayer(SRC.wing);

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  }, []);

  // Ambient beds.
  useEffect(() => {
    const on = enabled && active;
    try {
      rumble.loop = true;
      embers.loop = true;
      if (on) {
        rumble.volume = 0.45;
        rumble.play();
      } else stop(rumble);
      if (on && landed) {
        embers.volume = 0.22;
        embers.play();
      } else stop(embers);
    } catch {}
  }, [enabled, active, landed, rumble, embers]);

  // Silence everything when muted or unfocused.
  useEffect(() => {
    if (enabled && active) return;
    [thunder, whoosh, impact, energy, heartbeat, charge, shellCrack, shellBreak, growlEmerge, vocal, growlIdle, chirp, snort, breath, wing].forEach(stop);
  }, [enabled, active, thunder, whoosh, impact, energy, heartbeat, charge, shellCrack, shellBreak, growlEmerge, vocal, growlIdle, chirp, snort, breath, wing]);

  return useCallback(
    (cue: EggCue) => {
      if (!enabled || !active) return;
      switch (cue) {
        case 'thunder':
          fire(thunder, 0.55);
          break;
        case 'whoosh':
          fire(whoosh, 0.8);
          break;
        case 'impact':
          fire(impact, 1);
          break;
        case 'awaken':
          fire(energy, 0.6);
          break;
        case 'heartbeat':
          fire(heartbeat, 0.55);
          break;
        case 'tap':
          fire(energy, 0.5);
          break;
        case 'chargeStart':
          fire(charge, 0.7);
          break;
        case 'chargeEnd':
          stop(charge);
          break;
        case 'burst':
          fire(impact, 0.6);
          fire(energy, 0.8);
          break;
        case 'shockwave':
          fire(impact, 0.5);
          break;
        // Stage 2 — hatching and the hatchling's voice.
        case 'crack':
          fire(shellCrack, 0.55);
          break;
        case 'shellBreak':
          fire(shellBreak, 0.9);
          fire(energy, 0.25);
          break;
        case 'eyes':
          fire(energy, 0.35);
          break;
        case 'growlEmerge':
          fire(growlEmerge, 0.7);
          break;
        case 'vocal':
          fire(vocal, 0.75);
          break;
        case 'breath':
          fire(breath, 0.32);
          break;
        case 'wings':
          fire(wing, 0.6);
          break;
        case 'dissolve':
          fire(energy, 0.2);
          break;
        case 'growl':
          fire(growlIdle, 0.42);
          break;
        case 'chirp':
          fire(chirp, 0.45);
          break;
        case 'snort':
          fire(snort, 0.42);
          break;
      }
    },
    [enabled, active, thunder, whoosh, impact, energy, heartbeat, charge, shellCrack, shellBreak, growlEmerge, vocal, growlIdle, chirp, snort, breath, wing]
  );
}
