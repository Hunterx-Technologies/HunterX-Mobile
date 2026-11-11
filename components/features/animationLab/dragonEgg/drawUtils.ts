// Small drawing helpers shared by the Stage 1 scene and the Stage 2 hatchling.
// All are worklets and take the Skia API through SceneResources.

import type { SkCanvas, SkColor, SkRect, SkRSXform } from '@shopify/react-native-skia';

import { SK } from './constants';
import { clamp01 } from './math';
import type { SceneResources } from './renderFrame';
import { SPRITE_CELL } from './sprites';

export function rgba(r: number, g: number, b: number, a: number): SkColor {
  'worklet';
  return new Float32Array([r, g, b, clamp01(a)]);
}

export interface SpriteBatch {
  rects: SkRect[];
  xf: SkRSXform[];
  colors: SkColor[];
}

export function newBatch(): SpriteBatch {
  'worklet';
  return { rects: [], xf: [], colors: [] };
}

export function pushSprite(
  res: SceneResources,
  b: SpriteBatch,
  cell: number,
  x: number,
  y: number,
  size: number,
  rot: number,
  r: number,
  g: number,
  bl: number,
  a: number
) {
  'worklet';
  if (a <= 0.004 || size <= 0.1) return;
  const s = size / SPRITE_CELL;
  const c = Math.cos(rot) * s;
  const sn = Math.sin(rot) * s;
  const hw = SPRITE_CELL * 0.5;
  b.rects.push(res.cells[cell]);
  b.xf.push(res.Skia.RSXform(c, sn, x - (c * hw - sn * hw), y - (sn * hw + c * hw)));
  b.colors.push(rgba(r, g, bl, a));
}

export function flushBatch(canvas: SkCanvas, res: SceneResources, b: SpriteBatch, additive: boolean) {
  'worklet';
  if (b.rects.length === 0) return;
  const paint = res.Skia.Paint();
  paint.setBlendMode((additive ? SK.BlendPlus : SK.BlendSrcOver) as never);
  canvas.drawAtlas(res.atlas, b.rects, b.xf, paint, SK.BlendModulate as never, b.colors);
}

export function radialGlow(
  canvas: SkCanvas,
  res: SceneResources,
  x: number,
  y: number,
  radius: number,
  sx: number,
  sy: number,
  color: readonly number[],
  alpha: number,
  stops: number[],
  alphas: number[]
) {
  'worklet';
  if (alpha <= 0.003 || radius <= 0) return;
  const S = res.Skia;
  const cols: SkColor[] = [];
  for (let i = 0; i < alphas.length; i++) cols.push(rgba(color[0], color[1], color[2], alphas[i] * alpha));
  const paint = S.Paint();
  paint.setBlendMode(SK.BlendPlus as never);
  paint.setShader(S.Shader.MakeRadialGradient({ x: 0, y: 0 }, radius, cols, stops, SK.TileClamp as never));
  canvas.save();
  canvas.translate(x, y);
  canvas.scale(sx, sy);
  canvas.drawCircle(0, 0, radius, paint);
  canvas.restore();
}

export function strokeEllipse(
  canvas: SkCanvas,
  res: SceneResources,
  x: number,
  y: number,
  rx: number,
  ry: number,
  width: number,
  color: readonly number[],
  alpha: number,
  blur: number
) {
  'worklet';
  if (alpha <= 0.003 || rx <= 0) return;
  const S = res.Skia;
  const paint = S.Paint();
  paint.setStyle(SK.StyleStroke as never);
  paint.setStrokeWidth(width);
  paint.setBlendMode(SK.BlendPlus as never);
  paint.setColor(rgba(color[0], color[1], color[2], alpha));
  paint.setAntiAlias(true);
  if (blur > 0) paint.setMaskFilter(S.MaskFilter.MakeBlur(SK.BlurNormal as never, blur, true));
  canvas.drawOval(S.XYWHRect(x - rx, y - ry, rx * 2, ry * 2), paint);
}

