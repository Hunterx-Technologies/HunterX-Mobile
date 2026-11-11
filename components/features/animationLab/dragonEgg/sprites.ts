// Particle sprite atlas, generated once on the JS thread as raw premultiplied
// RGBA. Every particle in the scene is a tinted instance of one of these cells,
// so each particle group is a single drawAtlas call.

export const SPRITE = {
  glow: 0,
  streak: 1,
  smoke: 2,
  shard: 3,
} as const;

export const SPRITE_CELL = 128;
export const SPRITE_COUNT = 4;

function hash(x: number, y: number, s: number) {
  const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function vnoise(x: number, y: number, s: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, s);
  const b = hash(ix + 1, iy, s);
  const c = hash(ix, iy + 1, s);
  const d = hash(ix + 1, iy + 1, s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, s: number) {
  let v = 0;
  let a = 0.5;
  for (let i = 0; i < 5; i++) {
    v += a * vnoise(x, y, s + i);
    x *= 2.03;
    y *= 2.03;
    a *= 0.5;
  }
  return v;
}

/** Returns { width, height, pixels } with premultiplied white/grey sprites. */
export function buildSpriteAtlas() {
  const C = SPRITE_CELL;
  const width = C * SPRITE_COUNT;
  const height = C;
  const px = new Uint8Array(width * height * 4);

  const put = (cell: number, x: number, y: number, lum: number, a: number) => {
    const i = ((y * width) + cell * C + x) * 4;
    const al = Math.max(0, Math.min(1, a));
    const l = Math.max(0, Math.min(1, lum)) * al;
    px[i] = px[i + 1] = px[i + 2] = Math.round(l * 255);
    px[i + 3] = Math.round(al * 255);
  };

  // Shard polygon (unit space, centred).
  const shard: [number, number][] = [
    [-0.55, -0.2],
    [-0.15, -0.62],
    [0.42, -0.4],
    [0.6, 0.12],
    [0.18, 0.58],
    [-0.38, 0.42],
  ];
  const inShard = (x: number, y: number) => {
    let inside = false;
    for (let i = 0, j = shard.length - 1; i < shard.length; j = i++) {
      const [xi, yi] = shard[i];
      const [xj, yj] = shard[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };

  for (let y = 0; y < C; y++) {
    for (let x = 0; x < C; x++) {
      const u = ((x + 0.5) / C) * 2 - 1;
      const v = ((y + 0.5) / C) * 2 - 1;
      const r2 = u * u + v * v;

      // Glow: hot core + soft halo, fades to exactly 0 at the cell edge.
      const edge = Math.max(0, 1 - Math.sqrt(r2));
      const glow = (Math.exp(-r2 * 28) * 0.9 + Math.exp(-r2 * 5) * 0.35) * Math.min(1, edge * 4);
      put(SPRITE.glow, x, y, 1, glow);

      // Streak: elongated along x for sparks / fast embers.
      const sr = u * u * 1.1 + v * v * 40;
      const streak = (Math.exp(-sr * 3) + Math.exp(-sr * 0.6) * 0.25) * Math.min(1, edge * 6);
      put(SPRITE.streak, x, y, 1, streak);

      // Smoke: wispy fBm puff.
      const n = fbm(u * 2.2 + 5, v * 2.2 + 3, 7);
      const n2 = fbm(u * 5 + 1, v * 5 + 9, 3);
      const puff = Math.max(0, 1 - Math.sqrt(r2) * (1.05 - n * 0.5)) ** 1.6;
      put(SPRITE.smoke, x, y, 0.75 + n2 * 0.25, puff * (0.55 + n * 0.6));

      // Shard: faceted rock chip, lit from the top-left.
      if (inShard(u, v)) {
        const facet = vnoise(u * 3 + 2, v * 3 + 2, 11);
        const light = 0.35 + 0.65 * Math.max(0, 0.6 - (u + v) * 0.5) + facet * 0.2;
        put(SPRITE.shard, x, y, Math.min(1, light), 1);
      } else {
        put(SPRITE.shard, x, y, 0, 0);
      }
    }
  }

  return { width, height, pixels: px };
}
