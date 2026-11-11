// Original HunterX rune circle geometry, generated procedurally from a seed.
// Output is SVG path data in unit space (radius 1, centred on 0,0): the app
// turns it into Skia paths, and scripts/dragon-egg/render.mjs writes the same
// data to HunterX_Assets/dragon_egg/runes/*.svg.

export interface RuneCircleGeometry {
  /** Outer seal: double ring, glyph band and tick marks. */
  outer: string;
  /** Seven-point star and its vertex seals. */
  star: string;
  /** Inner counter-rotating glyph ring. */
  inner: string;
  /** Small seal used for the ring orbiting the falling egg. */
  orbit: string;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const f = (n: number) => (Math.abs(n) < 1e-6 ? '0' : n.toFixed(4));

function circle(r: number, cx = 0, cy = 0) {
  return `M${f(cx + r)} ${f(cy)}A${f(r)} ${f(r)} 0 1 0 ${f(cx - r)} ${f(cy)}A${f(r)} ${f(r)} 0 1 0 ${f(cx + r)} ${f(cy)}Z`;
}

type Stroke = [number, number][];

/**
 * One glyph as strokes inside a box: x in -0.5..0.5 (tangential),
 * y in 0..1 (radial, outward). A stem plus 1–3 angular marks.
 */
function makeGlyph(rand: () => number): Stroke[] {
  const strokes: Stroke[] = [];
  const stemX = (rand() - 0.5) * 0.3;
  strokes.push([
    [stemX, 0],
    [stemX, 1],
  ]);
  const marks = 1 + Math.floor(rand() * 3);
  for (let i = 0; i < marks; i++) {
    const kind = Math.floor(rand() * 6);
    const y = 0.2 + rand() * 0.6;
    const dir = rand() < 0.5 ? -1 : 1;
    switch (kind) {
      case 0: // diagonal branch
        strokes.push([
          [stemX, y],
          [stemX + dir * 0.42, y + 0.28],
        ]);
        break;
      case 1: // chevron
        strokes.push([
          [stemX - 0.38, y + 0.2],
          [stemX, y],
          [stemX + 0.38, y + 0.2],
        ]);
        break;
      case 2: // crossbar
        strokes.push([
          [stemX - 0.34, y],
          [stemX + 0.34, y],
        ]);
        break;
      case 3: // hook
        strokes.push([
          [stemX, y],
          [stemX + dir * 0.36, y],
          [stemX + dir * 0.36, y - 0.22],
        ]);
        break;
      case 4: // diamond eye
        strokes.push([
          [stemX, y - 0.14],
          [stemX + 0.2, y],
          [stemX, y + 0.14],
          [stemX - 0.2, y],
          [stemX, y - 0.14],
        ]);
        break;
      default: // twin ticks
        strokes.push([
          [stemX + dir * 0.18, y - 0.1],
          [stemX + dir * 0.38, y + 0.12],
        ]);
        strokes.push([
          [stemX - dir * 0.18, y - 0.1],
          [stemX - dir * 0.38, y + 0.12],
        ]);
        break;
    }
  }
  return strokes;
}

/** Places glyphs evenly around a ring between radius r0 and r1. */
function glyphRing(rand: () => number, count: number, r0: number, r1: number, width: number) {
  let d = '';
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const dir = [Math.cos(a), Math.sin(a)];
    const tan = [-Math.sin(a), Math.cos(a)];
    for (const s of makeGlyph(rand)) {
      s.forEach(([gx, gy], j) => {
        const rad = r0 + gy * (r1 - r0);
        const x = dir[0] * rad + tan[0] * gx * width;
        const y = dir[1] * rad + tan[1] * gx * width;
        d += `${j === 0 ? 'M' : 'L'}${f(x)} ${f(y)}`;
      });
    }
  }
  return d;
}

function ticks(count: number, r0: number, r1: number, majorEvery: number, majorR0: number) {
  let d = '';
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const ri = i % majorEvery === 0 ? majorR0 : r0;
    d += `M${f(c * ri)} ${f(s * ri)}L${f(c * r1)} ${f(s * r1)}`;
  }
  return d;
}

function starPolygon(points: number, step: number, r: number, phase: number) {
  let d = '';
  const visited = new Set<number>();
  for (let start = 0; start < points; start++) {
    if (visited.has(start)) continue;
    let i = start;
    let first = true;
    do {
      visited.add(i);
      const a = phase + (i / points) * Math.PI * 2;
      d += `${first ? 'M' : 'L'}${f(Math.cos(a) * r)} ${f(Math.sin(a) * r)}`;
      first = false;
      i = (i + step) % points;
    } while (i !== start);
    d += 'Z';
  }
  return d;
}

export function buildRuneCircle(seed = 0x48554e54 /* "HUNT" */): RuneCircleGeometry {
  const rand = rng(seed);

  const outer =
    circle(1.0) +
    circle(0.975) +
    circle(0.86) +
    glyphRing(rand, 30, 0.885, 0.955, 0.075) +
    ticks(120, 0.835, 0.855, 10, 0.81);

  let star = circle(0.76) + starPolygon(7, 3, 0.76, -Math.PI / 2);
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI / 2 + (i / 7) * Math.PI * 2;
    const cx = Math.cos(a) * 0.76;
    const cy = Math.sin(a) * 0.76;
    star += circle(0.055, cx, cy) + circle(0.022, cx, cy);
  }
  star += starPolygon(7, 2, 0.5, -Math.PI / 2 + Math.PI / 7);

  const inner =
    circle(0.47) + circle(0.4) + glyphRing(rand, 16, 0.41, 0.46, 0.06) + circle(0.26) + ticks(48, 0.26, 0.29, 4, 0.24);

  const orbit = circle(1.0) + circle(0.9) + glyphRing(rand, 22, 0.91, 0.99, 0.09) + ticks(66, 0.86, 0.9, 6, 0.83);

  return { outer, star, inner, orbit };
}

/** Standalone SVG document for one layer (used by the asset exporter). */
export function runeSvg(d: string, color: string, strokeWidth = 0.006) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1.02 -1.02 2.04 2.04" width="2048" height="2048">
  <path d="${d}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;
}
