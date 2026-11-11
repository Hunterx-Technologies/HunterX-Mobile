import { AlphaType, ColorType, Skia, type SkRuntimeEffect } from '@shopify/react-native-skia';

import { QUALITY_PRESETS, type QualityMode } from './constants';
import type { SceneResources } from './renderFrame';
import { buildRuneCircle } from './runes';
import { buildDragonShader, buildDragonSkinShader, buildEnvironmentShader, buildEggShader, buildTrailShader } from './shaders';
import { buildSpriteAtlas, SPRITE_CELL, SPRITE_COUNT } from './sprites';

// Shaders, the sprite atlas and rune paths are built once per quality tier and
// reused for the life of the app, so re-entering the screen or switching tiers
// back and forth costs nothing.

const cache = new Map<QualityMode, SceneResources>();
let shared: Pick<SceneResources, 'trail' | 'skin' | 'atlas' | 'cells' | 'runes'> | null = null;

function compile(name: string, src: string): SkRuntimeEffect {
  const effect = Skia.RuntimeEffect.Make(src);
  if (!effect) throw new Error(`[DragonEgg] ${name} shader failed to compile`);
  return effect;
}

function buildShared() {
  const data = buildSpriteAtlas();
  const atlas = Skia.Image.MakeImage(
    { width: data.width, height: data.height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Premul },
    Skia.Data.fromBytes(data.pixels),
    data.width * 4
  );
  if (!atlas) throw new Error('[DragonEgg] sprite atlas failed to build');
  const cells = Array.from({ length: SPRITE_COUNT }, (_, i) => Skia.XYWHRect(i * SPRITE_CELL, 0, SPRITE_CELL, SPRITE_CELL));
  const geo = buildRuneCircle();
  const path = (d: string) => {
    const p = Skia.Path.MakeFromSVGString(d);
    if (!p) throw new Error('[DragonEgg] rune path failed to parse');
    return p;
  };
  return {
    trail: compile('trail', buildTrailShader()),
    skin: compile('dragon skin', buildDragonSkinShader()),
    atlas,
    cells,
    runes: { outer: path(geo.outer), star: path(geo.star), inner: path(geo.inner), orbit: path(geo.orbit) },
  };
}

export function getSceneResources(quality: QualityMode): SceneResources {
  const hit = cache.get(quality);
  if (hit) return hit;
  if (!shared) shared = buildShared();
  const preset = QUALITY_PRESETS[quality];
  const res: SceneResources = {
    Skia,
    env: compile(`environment/${quality}`, buildEnvironmentShader(preset.octaves)),
    egg: compile(`egg/${quality}`, buildEggShader(preset.eggDetail)),
    dragon: compile(`dragon/${quality}`, buildDragonShader(preset.eggDetail)),
    ...shared,
    preset,
  };
  cache.set(quality, res);
  return res;
}
