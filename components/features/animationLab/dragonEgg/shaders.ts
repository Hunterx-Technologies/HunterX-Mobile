// SkSL sources for the Dragon Egg scene. Everything is procedural, so the
// artwork stays sharp at any pixel density and costs no texture memory.
// `build*Shader(quality)` bakes the quality tier in as constants (SkSL loops
// need constant bounds). Uniform order must match the arrays in renderFrame.ts.

const COMMON = /* glsl */ `
const float PI = 3.14159265;
const float3 C_ORANGE = float3(0.996, 0.357, 0.004);
const float3 C_RED = float3(0.945, 0.153, 0.188);
const float3 C_PURPLE = float3(0.616, 0.306, 0.867);
const float3 C_BLUE = float3(0.357, 0.549, 1.0);
const float3 C_SILVER = float3(0.722, 0.776, 0.82);

float hash21(float2 p) {
  p = fract(p * float2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float2 hash22(float2 p) {
  float n = hash21(p);
  return float2(n, hash21(p + n + 17.17));
}
float vnoise(float2 p) {
  float2 i = floor(p);
  float2 f = fract(p);
  float2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + float2(1.0, 0.0));
  float c = hash21(i + float2(0.0, 1.0));
  float d = hash21(i + float2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbmN(float2 p, int oct) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 6; i++) {
    if (i >= oct) break;
    s += a * vnoise(p);
    p = float2(p.x * 1.6 - p.y * 1.2, p.x * 1.2 + p.y * 1.6) + float2(3.1, 7.7);
    a *= 0.5;
  }
  return s;
}
// Voronoi: x = distance to the cell border, y = distance to the seed, z = cell id.
float3 voronoi(float2 x) {
  float2 n = floor(x);
  float2 f = fract(x);
  float md = 8.0;
  float2 mr = float2(0.0);
  float2 mg = float2(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      float2 g = float2(float(i), float(j));
      float2 r = g + hash22(n + g) - f;
      float d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; }
    }
  }
  float be = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      float2 g = mg + float2(float(i), float(j));
      float2 r = g + hash22(n + g) - f;
      float2 dd = r - mr;
      if (dot(dd, dd) > 0.00001) be = min(be, dot(0.5 * (mr + r), normalize(dd)));
    }
  }
  return float3(be, sqrt(md), hash21(n + mg));
}
float3 aces(float3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
// Molten core colour: deep red → HunterX red → orange → white-hot.
float3 molten(float x) {
  float3 c = mix(float3(0.18, 0.012, 0.006), C_RED * 0.85, smoothstep(0.0, 0.3, x));
  c = mix(c, C_ORANGE * 1.25, smoothstep(0.25, 0.7, x));
  c = mix(c, float3(1.0, 0.78, 0.45) * 1.7, smoothstep(0.75, 1.5, x));
  return c * smoothstep(0.0, 0.12, x);
}
`;

// ---------------------------------------------------------------------------
// Environment: storm sky, energy vortex, mountains, rocky ground, platform.
// ---------------------------------------------------------------------------
export function buildEnvironmentShader(octaves: number) {
  return /* glsl */ `
uniform float2 uRes;
uniform float2 uOrigin;
uniform float uTime;
uniform float uReveal;
uniform float uHorizon;
uniform float2 uPlat;
uniform float uPlatR;
uniform float uSquash;
uniform float3 uFlash;
uniform float3 uVortex;
uniform float uEggGlow;
uniform float uRuneGlow;
uniform float uImpact;
uniform float uCraterHeat;
uniform float uMagic;
uniform float uMode;
uniform float uPlatReveal;
${COMMON}
const int OCT = ${octaves};

float fbm(float2 p) { return fbmN(p, OCT); }

float3 sky(float2 p, float2 uv, float hy) {
  float3 col = mix(float3(0.06, 0.05, 0.08), float3(0.004, 0.004, 0.007), smoothstep(0.0, 0.55, hy));

  // Swirl the cloud domain around the energy vortex.
  float2 dv = (p - uVortex.xy) / uRes.y;
  float rv = length(dv);
  float ang = uVortex.z * 2.2 * exp(-rv * 2.6) + uTime * 0.05 * exp(-rv * 4.0);
  float ca = cos(ang);
  float sa = sin(ang);
  float2 cuv = uVortex.xy / uRes.y + float2(ca * dv.x - sa * dv.y, sa * dv.x + ca * dv.y);
  cuv.y *= 1.6;

  float2 w = float2(fbm(cuv * 1.7 + float2(uTime * 0.018, 0.0)),
                    fbm(cuv * 1.7 + float2(5.2, 1.3) - uTime * 0.013));
  float d = fbm(cuv * 1.25 + w * 1.35 + float2(uTime * 0.008, 0.0));
  float d2 = fbm(cuv * 3.1 - w * 0.7 + float2(-uTime * 0.022, 0.0));
  float dens = smoothstep(0.26, 0.78, d * 0.72 + d2 * 0.42);
  // Thin wisps drifting across the moon.
  float2 mwp = (p - uVortex.xy) / uRes.y;
  float wisp = smoothstep(0.3, 0.62, fbmN(float2(mwp.x * 6.0 - uTime * 0.025, mwp.y * 14.0) + w * 0.6, 4));
  float wispZone = exp(-dot(mwp * float2(0.6, 1.4), mwp * float2(0.6, 1.4)) * 30.0);
  dens = max(dens, wisp * wispZone * 0.8);
  // Self-shadowing: brighter where density falls off toward the light above.
  float dUp = fbm(cuv * 1.25 + w * 1.35 + float2(uTime * 0.008, -0.045));
  float lit = clamp((d - dUp) * 5.5 + 0.35, 0.0, 1.0);

  // ---- Small moon (~6% of screen width) behind the cloud layer ----
  float mr = min(uRes.x * 0.03, uRes.y * 0.035);
  float2 mp = (p - uVortex.xy) / mr;
  float md = length(mp);
  if (md < 1.02) {
    float3 sph = float3(mp, sqrt(max(1.0 - md * md, 0.0)));
    float limb = 0.6 + 0.4 * sph.z;
    float maria = smoothstep(0.38, 0.66, fbmN(mp * 1.4 + 3.0, 4));
    float craters = smoothstep(0.6, 0.78, vnoise(mp * 5.5 + 11.0)) * 0.1;
    // Waxing gibbous: a soft terminator on the lower-right limb.
    float phase = smoothstep(-0.25, 0.45, dot(sph, normalize(float3(-0.5, -0.3, 0.8))));
    float3 moon = float3(0.78, 0.77, 0.84) * limb * (1.0 - maria * 0.22 - craters) * mix(0.05, 1.0, phase);
    col = mix(col, moon, 1.0 - smoothstep(1.0 - 1.6 / mr, 1.0, md));
  }
  float mGlow = exp(-max(md - 1.0, 0.0) * 1.7) * step(1.0, md) * 0.06 + exp(-md * 0.22) * 0.012;
  col += float3(0.62, 0.6, 0.72) * mGlow;

  float3 under = float3(0.028, 0.027, 0.042);
  float3 top = float3(0.2, 0.2, 0.28);
  float3 cloud = mix(under, top, lit * lit);
  // Warm underglow from the egg and runes on low clouds.
  cloud += C_ORANGE * 0.07 * uEggGlow * smoothstep(0.45, 0.0, hy) * (1.0 - lit);
  // Moonlit cloud edges around the moon.
  cloud += float3(0.5, 0.48, 0.6) * exp(-md * 0.16) * (0.35 + 0.65 * lit) * 0.45;
  // Clouds veil the moon only partially, so it peeks through.
  col = mix(col, cloud, dens * mix(0.6, 0.92, smoothstep(1.0, 4.0, md)));

  // Brief violet flare where the egg breaks through the clouds (descent only).
  float flare = smoothstep(0.9, 1.5, uVortex.z);
  col += (C_PURPLE * 0.35 + C_BLUE * 0.1) * exp(-rv * rv * 60.0) * flare;

  // Lightning lights the clouds from inside.
  float2 fd = (p - uFlash.xy) / uRes.y;
  float fl = uFlash.z * exp(-dot(fd, fd) * 5.0);
  col += float3(0.55, 0.62, 0.95) * fl * (0.12 + dens * 0.95) * (0.5 + lit);

  // Mountain silhouettes on the horizon.
  float mx = p.x / uRes.y;
  float ridge = 0.035 + fbm(float2(mx * 2.4, 2.7)) * 0.075 + vnoise(float2(mx * 11.0, 1.0)) * 0.012;
  float ridge2 = 0.02 + fbm(float2(mx * 4.1 + 9.0, 5.1)) * 0.045;
  if (hy < ridge) {
    float edge = smoothstep(0.012, 0.0, ridge - hy);
    float3 m = float3(0.014, 0.013, 0.02) + float3(0.09, 0.085, 0.12) * edge * (0.5 + fl * 3.0);
    m += C_ORANGE * 0.035 * uEggGlow * (1.0 - edge);
    col = mix(col, m, 0.92);
  }
  if (hy < ridge2) col = mix(col, float3(0.006, 0.006, 0.009), 0.85);

  // Horizon haze.
  float haze = exp(-abs(hy) * 14.0);
  col += float3(0.05, 0.045, 0.065) * haze * (0.7 + 0.3 * fbm(float2(mx * 1.5 - uTime * 0.02, 0.5)));
  col += C_ORANGE * 0.05 * uEggGlow * haze;
  return col;
}

float3 ground(float2 p, float hy) {
  float dy = max(-hy, 0.0008);
  float depth = 0.14 / dy;
  float2 wp = float2((p.x - uPlat.x) / uRes.y * depth, depth);

  // Ancient rock: cobbles + fBm grit.
  float rock = fbm(wp * 1.4);
  float3 vc = voronoi(wp * 1.25 + rock * 0.4);
  float groove = smoothstep(0.0, 0.07, vc.x);
  float3 alb = float3(0.06, 0.056, 0.058) * (0.55 + 0.9 * rock) * (0.75 + 0.5 * vc.z);
  alb *= 0.45 + 0.55 * groove;

  // Platform in screen-ellipse space, matching the rune circle drawn on top.
  float2 e = (p - uPlat) / float2(uPlatR, uPlatR * uSquash);
  float r = length(e);
  float th = atan(e.y, e.x);
  // The platform manifests outward from beneath the egg after impact
  // (uPlatReveal 0 → 1); before that this is plain rocky ground.
  float pr = uPlatReveal;
  float plat = pr > 0.001 ? 1.0 - smoothstep(min(pr, 1.0), min(pr, 1.0) + 0.015, r) : 0.0;
  float stepFace = 0.0;
  if (pr > 0.001) {
    // Front face of the raised platform (visible below the near rim).
    float2 e2 = (p - uPlat - float2(0.0, uPlatR * 0.055)) / float2(uPlatR, uPlatR * uSquash);
    stepFace = (1.0 - smoothstep(1.0, 1.015, length(e2))) * (1.0 - plat) * step(0.0, e.y) * smoothstep(0.92, 1.0, pr);
  }
  if (plat > 0.0) {
    float seg = r < 0.42 ? 6.0 : (r < 0.68 ? 12.0 : 20.0);
    float ringD = min(min(abs(r - 0.42), abs(r - 0.68)), abs(r - 0.9));
    float a = fract(th / (2.0 * PI) * seg + (r < 0.68 ? 0.25 : 0.0));
    float joint = min(a, 1.0 - a) * r * 6.28 / seg;
    float slab = hash21(float2(floor(th / (2.0 * PI) * seg), floor(r * 4.0)));
    float wear = fbm(e * 5.0 + 11.0);
    float3 pa = float3(0.075, 0.07, 0.072) * (0.65 + 0.5 * slab) * (0.6 + 0.8 * wear);
    pa *= 0.35 + 0.65 * smoothstep(0.0, 0.012, ringD);
    pa *= 0.4 + 0.6 * smoothstep(0.0, 0.01, joint);
    // Carved engraving band.
    float band = smoothstep(0.012, 0.0, abs(r - 0.79)) * step(0.5, fract(th * 40.0 / PI));
    pa *= 1.0 - band * 0.45;
    // Rim highlight on the far edge.
    pa += float3(0.05, 0.052, 0.06) * smoothstep(0.93, 1.0, r) * smoothstep(0.2, -0.8, e.y);
    alb = mix(alb, pa, plat);
  }
  if (stepFace > 0.0) {
    float bands = 0.6 + 0.4 * step(0.5, fract(th * 18.0 / PI));
    alb = mix(alb, float3(0.03, 0.028, 0.03) * bands, stepFace);
  }

  // Impact scorch + glowing radial fractures.
  float scorch = uImpact * smoothstep(0.75, 0.0, r);
  alb *= 1.0 - scorch * 0.55;
  float2 pc = float2(th * 2.4, log(max(r, 0.02)) * 3.0);
  float3 cv = voronoi(pc + fbm(e * 3.0) * 0.6);
  float crackW = 0.06 * smoothstep(1.4, 0.15, r);
  float crack = (1.0 - smoothstep(0.0, crackW, cv.x)) * uImpact * smoothstep(1.35, 0.25, r);

  // Lighting: cold ambient, orange light from the egg, violet from the runes.
  float3 light = float3(0.42, 0.42, 0.55);
  light += C_ORANGE * uEggGlow * 2.6 / (1.0 + r * r * 5.5);
  light += C_PURPLE * uRuneGlow * 1.2 * exp(-(r - 0.88) * (r - 0.88) / 0.01);
  light += C_ORANGE * uRuneGlow * 0.7 * exp(-(r - 0.55) * (r - 0.55) / 0.006);
  light += float3(0.5, 0.58, 0.9) * uFlash.z * 0.6;
  float3 col = alb * light;
  col += molten(crack * (uCraterHeat * 1.3 + uEggGlow * 0.35)) * crack;

  // Distance fog and drifting ground mist.
  float fog = 1.0 - exp(-depth * 0.09);
  float mist = fbm(wp * float2(0.35, 0.9) + float2(uTime * 0.06, 0.0));
  float3 fogCol = float3(0.05, 0.043, 0.065) + C_PURPLE * 0.02 * uMagic;
  col = mix(col, fogCol, clamp(fog * 0.85 + mist * 0.22 * smoothstep(0.0, 0.25, -hy + 0.05), 0.0, 1.0));
  return col;
}

half4 main(float2 fc) {
  float2 p = fc + uOrigin;
  float2 uv = p / uRes;
  float hy = (uHorizon - p.y) / uRes.y;
  float3 col = hy > 0.0 ? sky(p, uv, hy) : ground(p, hy);

  if (uMode < 0.5) {
    // Vignette and fine grain.
    float2 vc = (uv - float2(0.5, 0.52)) * float2(1.0, 0.85);
    col *= 1.0 - smoothstep(0.28, 0.85, length(vc)) * 0.75;
    col += (hash21(fc + fract(uTime * 13.0) * 100.0) - 0.5) * 0.012;
  }
  col = aces(col * 1.35) * uReveal + float3(0.03, 0.035, 0.06) * uFlash.z * (1.0 - uReveal);
  return half4(half3(col), 1.0);
}
`;
}

// ---------------------------------------------------------------------------
// Dragon egg shell: overlapping keeled scales, volcanic grit, branching molten
// cracks, purple energy veins. Drawn into a rect of uSize; the egg fills it.
// uMode: 0 full · 1 shell only (no emission) · 2 emission only · 3 flatMode scale texture.
// ---------------------------------------------------------------------------
export function buildEggShader(detail: number) {
  return /* glsl */ `
uniform float2 uSize;
uniform float uTime;
uniform float uCrack;
uniform float uHeat;
uniform float uMagic;
uniform float uSpin;
uniform float uFlash;
uniform float uGround;
uniform float uMode;
uniform float uDissolve;
${COMMON}
const float DETAIL = ${detail.toFixed(1)};
const float3 C_AMBER = float3(1.0, 0.5, 0.13);

// Cellular reptile scales: x = distance to the scale's edge, yz = vector from
// the point to the scale's centre, w = per-scale id.
float4 scaleCells(float2 x) {
  float2 n = floor(x);
  float2 f = fract(x);
  float md = 8.0;
  float2 mr = float2(0.0);
  float2 mg = float2(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      float2 g = float2(float(i), float(j));
      float2 r = g + hash22(n + g) * 0.8 + 0.1 - f;
      float d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; }
    }
  }
  float be = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      float2 g = mg + float2(float(i), float(j));
      float2 r = g + hash22(n + g) * 0.8 + 0.1 - f;
      float2 dd = r - mr;
      if (dot(dd, dd) > 0.00001) be = min(be, dot(0.5 * (mr + r), normalize(dd)));
    }
  }
  return float4(be, mr, hash21(n + mg));
}

// Molten ramp for the egg: deep red → amber → white-hot core.
float3 amber(float x) {
  float3 c = mix(float3(0.2, 0.025, 0.006), C_AMBER * 0.95, smoothstep(0.05, 0.6, x));
  c = mix(c, float3(1.0, 0.76, 0.45) * 1.4, smoothstep(0.9, 1.7, x));
  return c * smoothstep(0.0, 0.15, x);
}

half4 main(float2 fc) {
  float2 q = (fc - uSize * 0.5) / (uSize * 0.5);
  q.y = -q.y;
  float flatMode = step(2.5, uMode);
  float aa = 2.4 / uSize.y;

  // Organic silhouette: wider base, narrower crown, a slight lean and lumps.
  float qx = q.x + 0.028 * q.y * q.y - 0.012;
  float ex = qx / (0.9 - 0.14 * q.y);
  float r2 = ex * ex + q.y * q.y;
  float lump = (fbmN(q * 2.3 + 17.0, 3) - 0.47) * 0.04;
  float rr = sqrt(r2) - lump;
  float alpha = flatMode > 0.5 ? 1.0 : 1.0 - smoothstep(1.0 - aa, 1.0 + aa * 0.5, rr);
  if (alpha <= 0.0) return half4(0.0);

  float z = sqrt(max(1.0 - min(rr * rr, 1.0), 0.0));
  float3 n = normalize(float3(ex, q.y * 0.92, z + 0.0001));
  float lon = atan(ex, z + 0.0001);
  float u = lon / PI + uSpin;
  float v = asin(clamp(q.y, -1.0, 1.0)) / (0.5 * PI);
  if (flatMode > 0.5) {
    u = fc.x / uSize.x + uSpin;
    v = q.y;
    n = float3(0.0, 0.0, 1.0);
    alpha = 1.0;
  }

  // ---- Reptilian scales: medium plates, smaller scales in natural zones ----
  float2 su = float2(u * 2.2, v * 1.8);
  float2 warp = (float2(fbmN(su + 1.3, 3), fbmN(su + 8.1, 3)) - 0.5) * 0.9;
  float2 gM = float2(u * 9.5, v * 7.2) + warp;
  float4 cell = scaleCells(gM);
  float seam = 0.0;
  if (DETAIL > 0.5) {
    float zone = fbmN(su * 1.4 + 31.0, 3) + abs(v) * 0.3;
    float4 cS = scaleCells(gM * 2.1 + 5.3);
    if (zone > 0.6) cell = cS;
    seam = 1.0 - smoothstep(0.0, 0.025, abs(zone - 0.6));
  }
  float b = cell.x;
  float2 toSeed = cell.yz;
  float id = cell.w;

  float dSeed = length(toSeed);
  float crevice = max(1.0 - smoothstep(0.0, 0.05, b), seam);
  // Overlap: each scale's upper part tucks beneath the scale above it, and
  // its lower edge is a raised lip lying over the scale below.
  float tuck = smoothstep(-0.05, 0.4, -toSeed.y);
  float lip = smoothstep(0.12, 0.02, b) * smoothstep(0.0, 0.3, toSeed.y);

  float3 T = normalize(float3(cos(lon), 0.0, -sin(lon)));
  float3 B = float3(0.0, 1.0, 0.0);
  float2 away = -toSeed / max(dSeed, 0.0001);
  // Rounded cap: the surface rolls off toward every edge, plus a faint keel
  // ridge down the middle of each scale and a downward-facing lean.
  float roll = (1.0 - smoothstep(0.0, 0.32, b)) * 1.1 + dSeed * 0.45;
  float keelX = -toSeed.x;
  float keel = exp(-keelX * keelX * 90.0) * smoothstep(0.35, -0.1, -toSeed.y);
  float2 slope = away * roll + float2(sign(keelX) * keel * 0.35, -0.28);
  float3 sn = normalize(n + (T * slope.x + B * slope.y) * 0.62);

  // Volcanic stone micro-surface.
  float stone = fbmN(float2(u * 10.0, v * 8.0) + id * 7.0, 4);
  float grit = fbmN(float2(u * 70.0, v * 52.0), 3);
  float pits = smoothstep(0.56, 0.76, grit);
  float grain = vnoise(float2(u * 250.0, v * 190.0));
  sn = normalize(sn + (T * (grain - 0.5) + B * (grit - 0.5)) * 0.28);
  float weather = smoothstep(0.035, 0.0, abs(fbmN(float2(u * 14.0, v * 11.0) + id * 3.0, 3) - 0.5));

  float3 alb = mix(float3(0.016, 0.015, 0.018), float3(0.036, 0.033, 0.032), stone) * (0.75 + 0.45 * fract(id * 7.31));
  float glassy = step(0.74, fract(id * 3.17));
  alb = mix(alb, float3(0.013, 0.012, 0.016), glassy * 0.65);
  alb *= (1.0 - pits * 0.4) * (1.0 - weather * 0.3);

  float ao = (1.0 - crevice * 0.9) * (1.0 - tuck * 0.68);
  ao *= 0.5 + 0.5 * smoothstep(-1.0, 0.15, q.y);
  // Contact shading where the shell meets the ground.
  ao *= 0.4 + 0.6 * smoothstep(-1.0, -0.7, q.y);

  // ---- Lighting: cold moonlit key, rune-orange bounce, faint violet ambience ----
  float3 V = float3(0.0, 0.0, 1.0);
  float3 L1 = normalize(float3(-0.55, 0.62, 0.55));
  float3 L2 = normalize(float3(0.1, -0.92, 0.38));
  float3 key = C_SILVER * (0.8 + uFlash * 2.2);
  float diff = max(dot(sn, L1), 0.0);
  float wrap = max((dot(sn, L1) + 0.25) / 1.25, 0.0);
  float rough = clamp(pits + weather * 0.5 + (1.0 - glassy) * 0.35, 0.0, 1.0);
  float spec = pow(max(dot(sn, normalize(L1 + V)), 0.0), mix(42.0, 9.0, rough)) * mix(0.13, 0.02, rough);
  float3 col = alb * (0.12 + wrap * key * 1.9) * ao;
  col += key * spec * ao;
  col += C_SILVER * lip * (diff * 0.07 + 0.006);
  col += C_SILVER * keel * pow(diff, 2.0) * 0.035 * ao;
  float diff2 = max(dot(sn, L2), 0.0);
  col += C_ORANGE * uGround * alb * diff2 * 3.2 * ao;
  col += C_PURPLE * alb * (0.7 + uMagic * 0.4) * ao;
  float fres = pow(1.0 - max(n.z, 0.0), 3.0) * (1.0 - flatMode);
  col += (C_PURPLE * 0.035 + C_BLUE * 0.02) * fres * smoothstep(-0.4, 0.6, n.y);

  // ---- Molten fractures: ridged-noise lines that wander and branch ----
  float2 cp = float2(u * 3.3, v * 2.5);
  cp += (float2(fbmN(cp * 1.2 + 4.0, 3), fbmN(cp * 1.2 + 9.0, 3)) - 0.5) * 0.6;
  float rA = abs(fbmN(cp, 4) * 2.0 - 1.0);
  float wA = 0.03 * (0.3 + 1.3 * vnoise(cp * 3.0));
  float crack = 1.0 - smoothstep(wA * 0.25, wA, rA);
  float core = 1.0 - smoothstep(0.0, wA * 0.3, rA);
  float inter = 0.0;
  if (DETAIL > 0.5) {
    float rB = abs(fbmN(cp * 2.3 + 7.0, 3) * 2.0 - 1.0);
    float branchMask = smoothstep(0.48, 0.66, fbmN(cp * 1.6 + 6.0, 2)) * (1.0 - smoothstep(0.0, 0.3, rA));
    float wB = 0.022 * (0.3 + vnoise(cp * 5.0));
    float cB = (1.0 - smoothstep(wB * 0.25, wB, rB)) * branchMask;
    crack = max(crack, cB * 0.85);
    core = max(core, (1.0 - smoothstep(0.0, wB * 0.3, rB)) * branchMask * 0.8);
    inter = crack * (1.0 - smoothstep(0.0, wB * 1.6, rB)) * (1.0 - smoothstep(0.0, wA * 1.6, rA));
  }
  float near = 1.0 - smoothstep(0.0, 0.16, rA);
  // Heat leaks into the scale seams right beside a fracture.
  crack = max(crack, crevice * (1.0 - smoothstep(0.0, 0.1, rA)) * 0.65);

  // Fractures spread up from the base through a noisy front.
  float front = fbmN(float2(u * 2.2, v * 2.0) + 7.0, 3) * 0.55 + (v * 0.5 + 0.5) * 0.55;
  float pres = 1.0 - smoothstep(uCrack * 1.15 - 0.1, uCrack * 1.15, front);
  crack *= pres;
  core *= pres;
  inter *= pres;
  near *= pres;

  float sel = mix(0.25, 1.0, smoothstep(0.35, 0.7, vnoise(cp * 1.3 + 5.0 + float2(0.0, uTime * 0.04))));
  float flow = vnoise(cp * 5.0 + float2(0.0, -uTime * 0.5)) * 0.5 + vnoise(cp * 11.0 - uTime * 0.3) * 0.5;
  float heat = uHeat * sel * (0.7 + 0.4 * flow);
  float3 emit = amber(heat * (0.45 + core * 0.75 + inter * 0.9)) * crack;
  // The fractures light the stone around them.
  col += C_AMBER * alb * near * near * heat * 7.0 * ao;
  emit += C_AMBER * near * near * heat * 0.025 * (1.0 - crack);
  emit += float3(1.0, 0.85, 0.65) * crack * uFlash * 1.1;

  float el = dot(emit, float3(0.3, 0.55, 0.15));
  emit = mix(emit, float3(el), 0.1);

  col = mix(col, float3(0.0), crack * 0.9);
  if (uMode > 1.5 && uMode < 2.5) col = float3(0.0);
  if (uMode < 0.5 || (uMode > 1.5 && uMode < 2.5) || flatMode > 0.5) col += emit;

  col = aces(col * 1.15);
  // Burns away into embers: noisy threshold with a glowing molten edge.
  if (uDissolve > 0.001) {
    float dn = fbmN(q * 3.2 + 23.0, 4);
    float th = uDissolve * 1.25 - 0.12;
    if (dn < th) return half4(0.0);
    float edgeD = 1.0 - smoothstep(th, th + 0.07, dn);
    col = mix(col, float3(1.0, 0.58, 0.2), edgeD);
  }
  if (uMode > 1.5 && uMode < 2.5) {
    float a = clamp(max(col.r, max(col.g, col.b)) * 1.2, 0.0, 1.0);
    return half4(half3(col * alpha), a * alpha);
  }
  return half4(half3(col * alpha), alpha);
}
`;
}

// ---------------------------------------------------------------------------
// Meteor fire trail. Local space: x across (-1..1), y along (0 = egg, 1 = tail).
// ---------------------------------------------------------------------------
export function buildTrailShader() {
  return /* glsl */ `
uniform float2 uSize;
uniform float uTime;
uniform float uPower;
${COMMON}

half4 main(float2 fc) {
  float2 q = float2(fc.x / uSize.x * 2.0 - 1.0, fc.y / uSize.y);
  float s = q.y;
  // Teardrop: widest just behind the egg, licking out to a ragged tail.
  float wdt = mix(0.85, 0.05, pow(s, 0.65)) * smoothstep(-0.05, 0.12, s + 0.1);
  float n = fbmN(float2(q.x * 2.5, s * 4.0 - uTime * 6.0), 4);
  float n2 = fbmN(float2(q.x * 6.0 + 3.0, s * 9.0 - uTime * 10.0), 3);
  float ax = abs(q.x + (n - 0.5) * 0.35 * s) / max(wdt, 0.001);
  float shape = 1.0 - smoothstep(0.15, 1.0, ax);
  float tongues = smoothstep(0.25, 0.75, n + (1.0 - s) * 0.45);
  float heat = shape * tongues * pow(1.0 - s, 1.3) * uPower;
  float3 col = molten(heat * 1.7) * (0.35 + 0.65 * tongues);
  // Thin blue-violet energy sheath at the flame edge.
  float sheath = exp(-pow((ax - 1.0) * 5.0, 2.0)) * pow(1.0 - s, 2.5) * smoothstep(0.4, 0.7, n2) * uPower;
  col += mix(C_BLUE, C_PURPLE, n2) * sheath * 0.45;
  // Drawn with additive blending, so alpha stays 0.
  return half4(half3(clamp(col, 0.0, 1.5)), 0.0);
}
`;
}

// ---------------------------------------------------------------------------
// Shadow Hatchling skin. Drawn in dragon units (the canvas is scaled so one
// unit ≈ 2–3 px), so the scales are fine and stay attached to each part.
// uShade darkens far-side limbs; uEmber drives the molten scale highlights.
// ---------------------------------------------------------------------------
export function buildDragonSkinShader() {
  return /* glsl */ `
uniform float uShade;
uniform float uEmber;
uniform float uTime;
uniform float uScale;
${COMMON}

half4 main(float2 p) {
  float2 g = p * uScale + float2(0.0, p.x * 0.18 * uScale);
  float2 n = floor(g);
  float2 f = fract(g);
  float md = 8.0;
  float md2 = 8.0;
  float2 mr = float2(0.0);
  float id = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      float2 c = float2(float(i), float(j));
      float2 r = c + hash22(n + c) * 0.8 + 0.1 - f;
      float d = dot(r, r);
      if (d < md) { md2 = md; md = d; mr = r; id = hash21(n + c); }
      else if (d < md2) { md2 = d; }
    }
  }
  float edge = sqrt(md2) - sqrt(md);
  float seam = 1.0 - smoothstep(0.0, 0.2, edge);
  // Each scale catches a little light on its upper-left face.
  float cap = clamp(dot(-mr, normalize(float2(-0.6, -0.8))) * 1.4 + 0.3, 0.0, 1.0) * (1.0 - seam);
  float grit = vnoise(p * uScale * 3.3);
  float3 col = mix(float3(0.04, 0.036, 0.048), float3(0.09, 0.08, 0.104), cap * 0.8 + grit * 0.25);
  col *= 0.8 + 0.4 * id;
  col *= 1.0 - seam * 0.45;
  col += float3(0.05, 0.03, 0.08) * cap * cap * 0.5;
  // A few molten scales, breathing slowly.
  float ember = step(0.988, id) * smoothstep(0.35, 0.7, vnoise(p * 0.08 + 3.0)) * uEmber * (0.55 + 0.45 * sin(uTime * 1.1 + id * 40.0));
  col += float3(1.0, 0.42, 0.08) * ember * (0.35 * (1.0 - seam));
  return half4(half3(col * uShade), 1.0);
}
`;
}

// ---------------------------------------------------------------------------
// Shadow Hatchling — real-time 3D character. The rig is a set of capsules and
// spheres (uA: endpoint A + radius, uB: endpoint B + material/group). Each
// pixel is ray-cast against them (orthographic, looking down -z), giving true
// 3D normals; overlapping parts blend softly. Stylised film lighting: warm
// front key, cool top fill, orange bounce from the runes, orange and
// purple-blue rims. Coordinates are dragon units (canvas scaled by uPx).
// Materials: 0 skin · 1 chest/throat (plates) · 2 horn/claw · 3 eye.  Groups (B.w / 10): 0 body ·
// 1 front legs · 2 head.
// ---------------------------------------------------------------------------
export const DRAGON_MAX_CAPS = 64;

export function buildDragonShader(detail: number) {
  return /* glsl */ `
uniform float4 uA[${64}];
uniform float4 uB[${64}];
uniform float uPx;
uniform float uTime;
uniform float uBlink;
uniform float uEye;
uniform float3 uLook;
uniform float uChest;
uniform float uGlow;
uniform float uLayer;
${COMMON}
const float DETAIL = ${detail.toFixed(1)};

float capT(float3 ro, float3 rd, float3 pa, float3 pb, float r) {
  float3 ba = pb - pa;
  float3 oa = ro - pa;
  float baba = dot(ba, ba);
  if (baba < 0.0001) {
    float b = dot(oa, rd);
    float c = dot(oa, oa) - r * r;
    float h = b * b - c;
    return h < 0.0 ? -1.0 : -b - sqrt(h);
  }
  float bard = dot(ba, rd);
  float baoa = dot(ba, oa);
  float rdoa = dot(rd, oa);
  float oaoa = dot(oa, oa);
  float a = baba - bard * bard;
  float b = baba * rdoa - baoa * bard;
  float c = baba * oaoa - baoa * baoa - r * r * baba;
  float h = b * b - a * c;
  if (h >= 0.0) {
    float t = (-b - sqrt(h)) / max(a, 0.00001);
    float y = baoa + t * bard;
    if (y > 0.0 && y < baba) return t;
    float3 oc = (y <= 0.0) ? oa : ro - pb;
    b = dot(rd, oc);
    c = dot(oc, oc) - r * r;
    h = b * b - c;
    if (h > 0.0) return -b - sqrt(h);
  }
  return -1.0;
}

float3 capN(float3 pos, float3 a, float3 b, float r) {
  float3 ba = b - a;
  float3 pa = pos - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
  return normalize(pa - h * ba + float3(0.0, 0.0, 0.0001));
}

half4 main(float2 p) {
  float3 ro = float3(p, 400.0);
  float3 rd = float3(0.0, 0.0, -1.0);
  float aa = 1.2 / uPx;
  float cov = 0.0;
  float z1 = -10000.0;
  float z2 = -10000.0;
  float4 A1 = float4(0.0);
  float4 B1 = float4(0.0);
  float4 A2 = float4(0.0);
  float4 B2 = float4(0.0);
  for (int i = 0; i < ${64}; i++) {
    float4 A = uA[i];
    float4 B = uB[i];
    if (A.w <= 0.0) continue;
    float grp = floor(B.w / 10.0 + 0.01);
    if (uLayer > 0.5 && uLayer < 1.5 && grp > 0.5 && grp < 1.5) continue;
    if (uLayer > 1.5 && (grp < 0.5 || grp > 1.5)) continue;
    float2 pa = p - A.xy;
    float2 ba = B.xy - A.xy;
    float hh = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
    float d = length(pa - ba * hh) - A.w;
    if (d > aa) continue;
    cov = max(cov, clamp(0.5 - d / aa, 0.0, 1.0));
    float t = capT(ro, rd, A.xyz, B.xyz, A.w);
    float z = t > 0.0 ? 400.0 - t : mix(A.z, B.z, hh);
    if (z > z1) { z2 = z1; A2 = A1; B2 = B1; z1 = z; A1 = A; B1 = B; }
    else if (z > z2) { z2 = z; A2 = A; B2 = B; }
  }
  if (cov <= 0.0) return half4(0.0);

  float3 pos = float3(p, z1);
  float3 n = capN(pos, A1.xyz, B1.xyz, A1.w);
  // Soft blend into the part behind at joints, plus contact occlusion.
  float w = smoothstep(0.0, 4.5, z1 - z2);
  if (z2 > -9999.0) {
    float3 n2 = capN(float3(p, z2), A2.xyz, B2.xyz, A2.w);
    n = normalize(mix(n2, n, 0.5 + 0.5 * w));
  }
  // Contact occlusion only where different parts meet (not along a chain).
  float sameChain = step(abs(B1.w - B2.w), 0.01) * step(length(A1.xyz - B2.xyz) * length(B1.xyz - A2.xyz), 0.01 + A1.w * A2.w * 4.0);
  float ao = z2 > -9999.0 ? mix(mix(0.72, 1.0, w), 1.0, sameChain) : 1.0;
  float grp = floor(B1.w / 10.0 + 0.01);
  float mat = B1.w - grp * 10.0;

  // Bone-local surface coordinates: scales stay attached to each part.
  float3 ab = B1.xyz - A1.xyz;
  float L = length(ab);
  float3 axis = L > 0.01 ? ab / L : float3(1.0, 0.0, 0.0);
  float3 u1 = normalize(cross(axis, float3(0.0, 0.0, 1.0)) + float3(0.0, 0.0001, 0.0));
  float3 u2 = cross(axis, u1);
  float sAx = dot(pos - A1.xyz, axis);
  float th = atan(dot(n, u2), dot(n, u1));
  // Continuous across joints (no per-bone seams).
  float2 uv = float2(pos.x + pos.z * 0.35, pos.y) * 1.05;

  float3 V = float3(0.0, 0.0, 1.0);
  float3 L1 = normalize(float3(-0.42, -0.5, 0.76));
  float3 L2 = normalize(float3(0.25, -1.0, 0.15));
  float3 L3 = normalize(float3(0.1, 1.0, 0.35));
  float3 col;

  if (mat > 2.5) {
    // ---- Eye: amber iris, vertical slit, glint, blinking lids ----
    float3 d = normalize(uLook);
    float3 up = normalize(float3(0.0, -1.0, 0.0) - d * dot(float3(0.0, -1.0, 0.0), d));
    float3 rt = cross(d, up);
    float k = dot(n, d);
    float vy = dot(n, up);
    float vx = dot(n, rt);
    float shut = max(uBlink, 1.0 - uEye);
    float lid = mix(1.3, -1.3, shut);
    if (vy > lid) {
      mat = 0.0;
    } else {
      float iris = smoothstep(0.2, 0.7, k);
      col = mix(float3(0.28, 0.06, 0.01), float3(1.0, 0.5, 0.06), iris);
      col += float3(1.0, 0.82, 0.42) * smoothstep(0.82, 0.98, k) * 0.7;
      float slit = smoothstep(0.17, 0.09, abs(vx)) * smoothstep(0.45, 0.7, k);
      col = mix(col, float3(0.03, 0.01, 0.0), slit * 0.94);
      float3 r = reflect(-L1, n);
      col += float3(1.0) * pow(max(dot(r, V), 0.0), 140.0) * 1.4;
      col += float3(1.0) * pow(max(dot(reflect(-normalize(float3(0.5, -0.3, 0.8)), n), V), 0.0), 300.0) * 0.6;
      col *= mix(0.55, 1.0, smoothstep(lid, lid - 0.25, vy));
      col *= uGlow * 0.15 + 0.85;
      col = aces(col * 1.25);
      return half4(half3(col * cov), cov);
    }
  }

  // ---- Surface detail ----
  float2 g = uv;
  float2 gn = floor(g);
  float2 gf = fract(g);
  float md = 8.0;
  float md2 = 8.0;
  float2 mr = float2(0.0);
  float id = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      float2 c = float2(float(i), float(j));
      float2 rr = c + hash22(gn + c) * 0.8 + 0.1 - gf;
      float dd = dot(rr, rr);
      if (dd < md) { md2 = md; md = dd; mr = rr; id = hash21(gn + c); }
      else if (dd < md2) { md2 = dd; }
    }
  }
  float seam = 1.0 - smoothstep(0.0, 0.2, sqrt(md2) - sqrt(md));
  float3 albedo;
  float specAmt = 0.18;
  float emit = 0.0;
  if (mat > 1.5) {
    // Horn / claw: ivory-charcoal keratin, lighter toward the tip.
    // Keratin: dark at the base, warming toward thin tips.
    float thin = smoothstep(1.6, 0.5, A1.w);
    albedo = mix(float3(0.075, 0.068, 0.07), float3(0.3, 0.26, 0.22), thin);
    specAmt = 0.3;
    seam = 0.0;
  } else {
    // Charcoal-obsidian scales with a faint violet sheen.
    albedo = mix(float3(0.038, 0.034, 0.046), float3(0.072, 0.063, 0.09), id) * (1.0 - seam * 0.45);
    n = normalize(n + (axis * mr.x + u2 * mr.y) * 0.18 * (1.0 - seam) * DETAIL);
    // Chest and throat plates (only there): warmer, seams faintly molten.
    float belly = (mat > 0.5) ? smoothstep(0.1, 0.6, n.y + n.x * 0.35) * smoothstep(-0.1, 0.4, n.z) : 0.0;
    if (belly > 0.0) {
      float plate = fract(sAx * 0.42 + 0.3);
      float line = 1.0 - smoothstep(0.0, 0.07, min(plate, 1.0 - plate));
      albedo = mix(albedo, float3(0.13, 0.085, 0.07) * (1.0 - line * 0.5), belly);
      emit += line * belly * uChest * 0.55;
    }
    // A rare molten scale.
    emit += step(0.992, id) * (1.0 - seam) * 0.3 * (0.6 + 0.4 * sin(uTime * 1.2 + id * 30.0)) * uGlow;
  }

  float dif = max(dot(n, L1), 0.0);
  float wrap = max((dot(n, L1) + 0.35) / 1.35, 0.0);
  float3 H = normalize(L1 + V);
  float spec = pow(max(dot(n, H), 0.0), 26.0) * specAmt;
  col = albedo * (float3(1.0, 0.8, 0.62) * wrap * 1.9 + float3(0.36, 0.33, 0.55) * max(dot(n, L2), 0.0) * 0.6 + float3(1.0, 0.45, 0.12) * max(dot(n, L3), 0.0) * 0.9 * uGlow + float3(0.12, 0.1, 0.16));
  col += float3(1.0, 0.85, 0.7) * spec * (0.5 + dif);
  col *= ao;
  float fres = pow(1.0 - max(n.z, 0.0), 2.4);
  col += float3(0.42, 0.5, 1.0) * fres * smoothstep(-0.3, 0.7, dot(n.xy, normalize(float2(-0.8, -0.6)))) * 0.85;
  col += float3(1.0, 0.5, 0.16) * fres * smoothstep(-0.3, 0.7, dot(n.xy, normalize(float2(0.55, 0.85)))) * 0.6 * uGlow;
  col += float3(1.0, 0.45, 0.1) * emit;

  col = aces(col * 1.2);
  return half4(half3(col * cov), cov);
}
`;
}
