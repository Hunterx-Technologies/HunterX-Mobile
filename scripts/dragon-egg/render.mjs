#!/usr/bin/env node
// Headless renderer for the Dragon Egg Awakening scene.
//
// Uses CanvasKit (the same Skia build react-native-skia ships for web) wrapped
// in react-native-skia's own JS API, and runs the app's renderFrame.ts
// unchanged. Two jobs:
//
//   node scripts/dragon-egg/render.mjs frames [--out dir (default: $TMPDIR/dragon-egg-preview)] [--w 390] [--h 560] [--scale 2] [--quality balanced] [--times 0.5,2.8,...]
//       Renders timeline frames to PNG for visual review. Also compiles every
//       shader in every quality tier and fails loudly on SkSL errors.
//
//       Add --hatch to render the Stage 2 hatch clock instead (e.g. --hatch --times 3,5,7.4,12).
//
//   node scripts/dragon-egg/render.mjs assets [--size 2048]
//       Exports the layered artwork into HunterX_Assets/dragon_egg/.
//       Use --size 8192 for 8K source masters (slow, large files).

import { Buffer } from 'node:buffer';
import { createRequire, registerHooks } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Let Node load the app's extensionless TS imports (`./math` → `./math.ts`).
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && !path.extname(specifier) && context.parentURL?.endsWith('.ts')) {
      return next(`${specifier}.ts`, context);
    }
    return next(specifier, context);
  },
});

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const SCENE = path.join(ROOT, 'components/features/animationLab/dragonEgg');
const mod = (f) => import(pathToFileURL(path.join(SCENE, f)).href);

const args = process.argv.slice(2);
const cmd = args[0] ?? 'frames';
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};

const CanvasKitInit = require(path.join(ROOT, 'node_modules/canvaskit-wasm/bin/full/canvaskit.js'));
const { JsiSkApi } = require(path.join(ROOT, 'node_modules/@shopify/react-native-skia/lib/commonjs/skia/web/JsiSkia.js'));

const CK = await CanvasKitInit({ locateFile: (f) => path.join(ROOT, 'node_modules/canvaskit-wasm/bin/full', f) });
globalThis.CanvasKit = CK;
const Skia = JsiSkApi(CK);

const { QUALITY_PRESETS } = await mod('constants.ts');
const { buildEnvironmentShader, buildEggShader, buildTrailShader, buildDragonSkinShader, buildDragonShader } = await mod('shaders.ts');
const { buildSpriteAtlas, SPRITE_CELL, SPRITE_COUNT } = await mod('sprites.ts');
const { buildRuneCircle, runeSvg } = await mod('runes.ts');
const { drawScene } = await mod('renderFrame.ts');

function compile(name, src) {
  let error = '';
  const eff = CK.RuntimeEffect.Make(src, (e) => (error = e));
  if (!eff) {
    const lines = src.split('\n');
    console.error(`\n✗ ${name} failed to compile:\n${error}`);
    const m = /(\d+):/.exec(error);
    if (m) {
      const ln = Number(m[1]);
      for (let i = Math.max(0, ln - 4); i < Math.min(lines.length, ln + 3); i++) console.error(`${i + 1}: ${lines[i]}`);
    }
    process.exit(1);
  }
  eff.delete();
  const wrapped = Skia.RuntimeEffect.Make(src);
  if (!wrapped) throw new Error(`${name}: wrapper compile failed`);
  return wrapped;
}

function buildResources(quality) {
  const preset = QUALITY_PRESETS[quality];
  const atlasData = buildSpriteAtlas();
  const atlas = Skia.Image.MakeImage(
    { width: atlasData.width, height: atlasData.height, colorType: 4, alphaType: 2 },
    Skia.Data.fromBytes(atlasData.pixels),
    atlasData.width * 4
  );
  const cells = Array.from({ length: SPRITE_COUNT }, (_, i) => Skia.XYWHRect(i * SPRITE_CELL, 0, SPRITE_CELL, SPRITE_CELL));
  const geo = buildRuneCircle();
  const runes = Object.fromEntries(Object.entries(geo).map(([k, d]) => [k, Skia.Path.MakeFromSVGString(d)]));
  return {
    Skia,
    env: compile(`env/${quality}`, buildEnvironmentShader(preset.octaves)),
    egg: compile(`egg/${quality}`, buildEggShader(preset.eggDetail)),
    dragon: compile(`dragon/${quality}`, buildDragonShader(preset.eggDetail)),
    trail: compile('trail', buildTrailShader()),
    skin: compile('skin', buildDragonSkinShader()),
    atlas,
    cells,
    runes,
    preset,
    atlasData,
    geo,
  };
}

function savePng(surface, file) {
  const img = surface.makeImageSnapshot();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(img.encodeToBytes()));
}

function frameInput(w, h, t, extra = {}) {
  const state = t < 6 ? 0 : t < 9 ? 2 : t < 10.6 ? 3 : 4;
  const since = state === 2 ? 6 : state === 3 ? 9 : 10.6;
  return {
    w,
    h,
    t,
    state,
    stateSince: since,
    charge: 0,
    taps: [-99, -99, -99, -99],
    burstT: -99,
    waveT: -99,
    runeAngle: t * 0.35,
    glow: 1,
    density: 1,
    particles: true,
    smoke: true,
    reducedMotion: false,
    stage: 1,
    hatchT: -1,
    ...extra,
  };
}

if (cmd === 'frames') {
  const w = Number(opt('w', 390));
  const h = Number(opt('h', 560));
  const scale = Number(opt('scale', 2));
  const out = path.resolve(opt('out', path.join(os.tmpdir(), 'dragon-egg-preview')));
  const quality = opt('quality', 'balanced');
  // --range start:end:fps renders an evenly spaced sequence (for video);
  // --shard i/n renders every n-th frame of it, so several processes can split the work.
  let times = opt('times', '0.4,1.75,2.6,3.5,3.95,4.08,4.5,5.5,6.6,7.5,9.4,12,14.2').split(',').map(Number);
  const range = opt('range', '');
  if (range) {
    const [a, b, fps] = range.split(':').map(Number);
    times = [];
    for (let i = 0; a + i / fps <= b + 1e-9; i++) times.push(Number((a + i / fps).toFixed(4)));
  }
  const [shard, shards] = opt('shard', '0/1').split('/').map(Number);
  times = times.filter((_, i) => i % shards === shard);
  const hatchMode = args.includes('--hatch');
  const states = !args.includes('--no-states') && !hatchMode;

  // Every quality tier must compile.
  for (const q of Object.keys(QUALITY_PRESETS)) buildResources(q);
  const res = buildResources(quality);
  console.log(`✓ shaders compile in all tiers. Rendering ${times.length} frames (${w}x${h} @${scale}x, ${quality})`);

  const surface = Skia.Surface.Make(w * scale, h * scale);
  for (const t of times) {
    const c = surface.getCanvas();
    c.clear(Skia.Color('black'));
    c.save();
    c.scale(scale, scale);
    const t0 = performance.now();
    // --hatch: `t` is the Stage 2 hatch clock; the environment sits in its settled idle.
    drawScene(c, res, hatchMode ? frameInput(w, h, 14 + t, { stage: 2, hatchT: t }) : frameInput(w, h, t));
    c.restore();
    surface.flush();
    savePng(surface, path.join(out, `t${t.toFixed(3).padStart(6, '0')}.png`));
    console.log(`  t=${t}s  ${(performance.now() - t0).toFixed(0)}ms (CPU raster)`);
  }
  // Interaction states.
  const extras = !states ? {} : {
    charging: frameInput(w, h, 13, { state: 1, charge: 0.9 }),
    tap: frameInput(w, h, 13, { taps: [12.82, -99, -99, -99] }),
    release: frameInput(w, h, 13, { state: 3, stateSince: 12.7, burstT: 12.75 }),
  };
  for (const [name, f] of Object.entries(extras)) {
    const c = surface.getCanvas();
    c.clear(Skia.Color('black'));
    c.save();
    c.scale(scale, scale);
    drawScene(c, res, f);
    c.restore();
    surface.flush();
    savePng(surface, path.join(out, `state-${name}.png`));
  }
  console.log(`✓ wrote ${out}`);
} else if (cmd === 'assets') {
  const size = Number(opt('size', 2048));
  const base = path.join(ROOT, 'HunterX_Assets/dragon_egg');
  const res = buildResources('ultra');
  const dirs = ['source', 'layers', 'textures', 'particles', 'runes', 'environment', 'audio'];
  for (const d of dirs) fs.mkdirSync(path.join(base, d), { recursive: true });

  const eggW = Math.round(size * 0.78);
  const eggH = size;
  const eggLayer = (file, mode, u, w = eggW, h = eggH) => {
    const s = Skia.Surface.Make(w, h);
    const c = s.getCanvas();
    c.clear(Skia.Color('transparent'));
    const p = Skia.Paint();
    p.setShader(res.egg.makeShader([w, h, 3.0, u.crack, u.heat, u.magic, 0.44, 0, u.ground, mode, 0]));
    c.drawRect(Skia.XYWHRect(0, 0, w, h), p);
    s.flush();
    savePng(s, path.join(base, file));
    console.log(`  ${file}`);
  };
  const awake = { crack: 1, heat: 0.9, magic: 0.6, ground: 0.5 };
  eggLayer('source/dragon_egg_master.png', 0, awake);
  eggLayer('layers/egg_base_shell.png', 1, { crack: 1, heat: 0, magic: 0, ground: 0.2 });
  eggLayer('layers/egg_molten_cracks.png', 2, { crack: 1, heat: 1, magic: 0, ground: 0 });
  eggLayer('layers/egg_purple_energy.png', 2, { crack: 0, heat: 0, magic: 1, ground: 0 });
  eggLayer('layers/egg_dormant.png', 0, { crack: 0.42, heat: 0.14, magic: 0.15, ground: 0.1 });
  eggLayer('textures/dragon_scale_texture.png', 3, { crack: 0, heat: 0, magic: 0, ground: 0 }, size, size);

  // Orange heartbeat glow.
  {
    const s = Skia.Surface.Make(size, size);
    const c = s.getCanvas();
    c.clear(Skia.Color('transparent'));
    const p = Skia.Paint();
    p.setShader(
      Skia.Shader.MakeRadialGradient({ x: size / 2, y: size / 2 }, size / 2,
        [Skia.Color('rgba(254,91,1,0.85)'), Skia.Color('rgba(254,91,1,0.3)'), Skia.Color('rgba(254,91,1,0)')], [0, 0.35, 1], 0)
    );
    c.drawRect(Skia.XYWHRect(0, 0, size, size), p);
    savePng(s, path.join(base, 'layers/orange_energy_glow.png'));
  }

  // Environment: storm, ground/platform.
  const envW = Math.round(size * 0.75);
  const envH = size * 1.33;
  {
    const s = Skia.Surface.Make(envW, envH);
    const c = s.getCanvas();
    const p = Skia.Paint();
    const hz = envH * 0.53;
    p.setShader(res.env.makeShader([envW, envH, 0, 0, 3, 1, hz, envW / 2, envH * 0.75, envW * 0.47, 0.3, envW * 0.3, envH * 0.2, 0.5, envW * 0.66, envH * 0.13, 0.8, 0, 0, 0, 0, 0.3, 1, 0]));
    c.drawRect(Skia.XYWHRect(0, 0, envW, envH), p);
    savePng(s, path.join(base, 'environment/background_storm.png'));
    const s2 = Skia.Surface.Make(envW, envH);
    const c2 = s2.getCanvas();
    const p2 = Skia.Paint();
    p2.setShader(res.env.makeShader([envW, envH, 0, 0, 3, 1, hz, envW / 2, envH * 0.75, envW * 0.47, 0.3, 0, 0, 0, envW * 0.66, envH * 0.13, 0.5, 0.8, 0.8, 1, 0.3, 0.4, 1, 1]));
    c2.drawRect(Skia.XYWHRect(0, 0, envW, envH), p2);
    savePng(s2, path.join(base, 'environment/ground_platform.png'));
    console.log('  environment/*.png');
  }

  // Particles: sprite atlas cells + fire trail.
  {
    const { atlasData } = res;
    const names = ['magic_particle_glow', 'ember_spark_streak', 'smoke_puff', 'rock_shard'];
    names.forEach((n, i) => {
      const s = Skia.Surface.Make(SPRITE_CELL * 4, SPRITE_CELL * 4);
      const c = s.getCanvas();
      c.clear(Skia.Color('transparent'));
      c.drawImageRectOptions(res.atlas, res.cells[i], Skia.XYWHRect(0, 0, SPRITE_CELL * 4, SPRITE_CELL * 4), 1, 2, Skia.Paint());
      savePng(s, path.join(base, `particles/${n}.png`));
    });
    const tw = Math.round(size * 0.4);
    const th = size;
    const s = Skia.Surface.Make(tw, th);
    const c = s.getCanvas();
    c.clear(Skia.Color('transparent'));
    const p = Skia.Paint();
    p.setBlendMode(12);
    p.setShader(res.trail.makeShader([tw, th, 1.3, 1]));
    c.drawRect(Skia.XYWHRect(0, 0, tw, th), p);
    savePng(s, path.join(base, 'particles/fire_trail.png'));
    void atlasData;
    console.log('  particles/*.png');
  }

  // Runes: vector SVG + PNG renders.
  {
    const colors = { outer: '#FE5B01', star: '#9D4EDD', inner: '#FFD38C', orbit: '#5B8CFF' };
    for (const [k, d] of Object.entries(res.geo)) {
      fs.writeFileSync(path.join(base, `runes/rune_${k}.svg`), runeSvg(d, colors[k]));
    }
    const all = Object.entries(res.geo).filter(([k]) => k !== 'orbit').map(([k, d]) => `  <path d="${d}" stroke="${colors[k]}"/>`).join('\n');
    fs.writeFileSync(
      path.join(base, 'runes/rune_circle_full.svg'),
      `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1.02 -1.02 2.04 2.04" width="2048" height="2048">\n<g fill="none" stroke-width="0.006" stroke-linecap="round" stroke-linejoin="round">\n${all}\n</g>\n</svg>\n`
    );
    const s = Skia.Surface.Make(size, size);
    const c = s.getCanvas();
    c.clear(Skia.Color('transparent'));
    c.translate(size / 2, size / 2);
    c.scale(size / 2.04, size / 2.04);
    for (const [k, col] of [['outer', '#FE5B01'], ['star', '#B98CFF'], ['inner', '#FFD38C']]) {
      for (const [wd, a, blur] of [[0.03, 0.25, 0.012], [0.006, 1, 0]]) {
        const p = Skia.Paint();
        p.setStyle(1);
        p.setStrokeWidth(wd);
        p.setStrokeCap(1);
        p.setAntiAlias(true);
        p.setColor(Skia.Color(col));
        p.setAlphaf(a);
        if (blur) p.setMaskFilter(Skia.MaskFilter.MakeBlur(0, blur, true));
        c.drawPath(res.runes[k], p);
      }
    }
    savePng(s, path.join(base, 'runes/rune_circle_glow.png'));
    console.log('  runes/*.svg, runes/rune_circle_glow.png');
  }
  console.log(`✓ assets written to ${base}`);
} else {
  console.error(`Unknown command "${cmd}". Use "frames" or "assets".`);
  process.exit(1);
}
