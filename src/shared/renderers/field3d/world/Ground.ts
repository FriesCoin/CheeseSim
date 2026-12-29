// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The moon of cheese near the field: real hills and holes, pools of molten cheese and a river of it.
 *
 * Its shape is worked out once, on the graphics card, into pictures seen from above (a sharp one near the field and a coarse one
 * of the rest). So is what light reaches each spot: the sun with soft shadows, the open sky, and the glow of the pools. After that
 * the ground costs no more than any other surface.
 */

import * as THREE from "three";
import { HEAVEN_GLSL, Heaven, SUN } from "./heaven";
import { BLOCKS, FAR, FLAT, GROUND_Z, LEVEL, NEAR, PIT, POOLS, RIVER, SHOP } from "./layout";
import { NOISE_GLSL } from "./noise";
import { STORE_LIGHT_GLSL } from "./storeLight";

/** Most stones that cast a shadow. */
export const MOST_STONES = 48;

const number = (v: number) => v.toFixed(4);
const vectors = (list: number[][]) => list.map((v) => `vec3(${v.map(number).join(", ")})`).join(", ");

const SHAPE_GLSL = `
  ${NOISE_GLSL}
  const vec3 POOLS[${POOLS.length}] = vec3[${POOLS.length}](${vectors(POOLS)});
  const vec3 RIVER[${RIVER.length}] = vec3[${RIVER.length}](${vectors(RIVER)});
  const vec2 SHOP = vec2(${number(SHOP.x)}, ${number(SHOP.y)});
  const vec3 FLAT[${FLAT.length}] = vec3[${FLAT.length}](${vectors(FLAT)});

  float poolAt(vec2 p) {
    vec2 q = p + (vec2(noise(p * 0.42), noise(p * 0.42 + 31.0)) - 0.5) * 1.5 + (vec2(noise(p * 1.7 + 5.0), noise(p * 1.7 + 9.0)) - 0.5) * 0.30;
    float d = 1000.0;
    for (int i = 0; i < ${POOLS.length}; i++) d = min(d, length(q - POOLS[i].xy) - POOLS[i].z);
    for (int i = 1; i < ${RIVER.length}; i++) {
      vec3 a = RIVER[i - 1], b = RIVER[i];
      float t = clamp(dot(q - a.xy, b.xy - a.xy) / dot(b.xy - a.xy, b.xy - a.xy), 0.0, 1.0);
      float to = length(q - mix(a.xy, b.xy, t)) - mix(a.z, b.z, t);
      float k = max(0.9 - abs(d - to), 0.0) / 0.9;
      d = min(d, to) - k * k * 0.225;
    }
    return d;
  }

  /** One size of round holes: at most one in each square of a grid, never over its edge. */
  void holes(vec2 p, float cell, float turn, float amount, float seed, inout float h, inout float deep) {
    mat2 m = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
    vec2 id = floor(m * p / cell);
    vec2 r1 = hash2(id + seed), r2 = hash2(id + seed + 50.0);
    if (r1.x > amount) return;
    float radius = mix(0.12, 0.42, r2.x * r2.x);
    vec2 middle = ((id + 0.5 + (hash2(id + seed + 90.0) * 2.0 - 1.0) * (0.5 - radius * 1.16)) * cell) * m;
    radius *= cell;
    // None by the field, the pools or the store
    vec2 clear = abs(middle) - vec2(${number(LEVEL[0] - 0.4)}, ${number(LEVEL[1] - 0.4)});
    if (max(clear.x, clear.y) < radius * 1.2 || poolAt(middle) < radius + 1.0 || length(middle - SHOP) < radius + 3.9) return;
    for (int i = 0; i < ${FLAT.length}; i++) if (length(middle - FLAT[i].xy) < radius + FLAT[i].z + 0.2) return;
    float r = length(p - middle) / radius;
    if (r > 1.16) return;
    // (Round, but never upright: a wall straight down can't be drawn from above)
    float bowl = pow(max(1.0 - r * r, 0.0), 0.85);
    h -= radius * mix(0.55, 1.05, r2.y) * bowl * smoothstep(1.02, 0.90, r) + 0.05 * radius * (1.0 - smoothstep(0.98, 1.16, r));
    deep = max(deep, bowl);
  }
`;

const VERTEX = "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

/** red: height. green: how far from the molten cheese. blue: how deep in a hole. alpha: height with what stands there, for shadows. */
const SHAPE = `
  varying vec2 at;
  uniform float reach;
  uniform vec4 stones[${MOST_STONES}];
  ${SHAPE_GLSL}
  void main() {
    vec2 p = (at * 2.0 - 1.0) * reach;
    float r = length(p), pool = poolAt(p), beyond = max(r - 11.0, 0.0);
    // Level by the field, the pools and the store, lumpy elsewhere, and falling away like a small moon
    float calm = smoothstep(0.2, 4.5, length(max(abs(p) - vec2(${LEVEL.map(number).join(", ")}), 0.0)));
    calm *= smoothstep(-0.2, 3.5, pool) * smoothstep(3.6, 6.4, length(p - SHOP));
    for (int i = 0; i < ${FLAT.length}; i++) calm *= smoothstep(FLAT[i].z, FLAT[i].z + 2.4, length(p - FLAT[i].xy));
    // (Past the horizon it goes on straight, and ends at the foot of the painted hills)
    float h = ${number(GROUND_Z)} - (beyond < 28.5 ? beyond * beyond / 800.0 : 1.0153 + (beyond - 28.5) * 0.07125);
    h += calm * ((fbm(p * 0.11 + 3.0) - 0.5) * 1.7 + (noise(p * 0.55) - 0.5) * 0.26 + (noise(p * 1.9 + 4.0) - 0.5) * 0.05);
    h += (fbm(vec3(p * 0.021, 2.0)) - 0.45) * 9.0 * smoothstep(30.0, 110.0, r);
    float deep = 0.0;
    holes(p, 8.6, 0.5, 0.60, 11.0, h, deep);
    if (deep <= 0.0) holes(p, 3.3, 1.3, 0.60, 23.0, h, deep);
    if (deep <= 0.0 && r < 34.0) holes(p, 1.25, 2.2, 0.50, 41.0, h, deep);
    // Banks around the pools, a little higher than the ground
    h += 0.11 * exp(-pow((pool - 1.15) / 0.5, 2.0)) - 0.30 * (1.0 - smoothstep(-0.05, 1.0, pool));

    float tall = h;
    for (int i = 0; i < ${MOST_STONES}; i++) {
      float d = length(p - stones[i].xy) / max(stones[i].z, 0.001);
      if (d < 1.0) tall = max(tall, h + stones[i].w * sqrt(1.0 - d * d));
    }
    ${BLOCKS.map(
      ([x, y, turn, deep, wide, high]) => `{
      vec2 q = abs(mat2(${number(Math.cos(turn))}, ${number(-Math.sin(turn))}, ${number(Math.sin(turn))}, ${number(
        Math.cos(turn)
      )}) * (p - vec2(${number(x)}, ${number(y)})));
      if (q.x < ${number(deep)} && q.y < ${number(wide)}) tall = max(tall, h + ${number(high)});
    }`
    ).join("\n    ")}
    gl_FragColor = vec4(h, pool, deep, tall);
  }
`;

/** red: height. green, blue: which way the ground faces. alpha: how far from the molten cheese. */
const FACING = `
  varying vec2 at;
  uniform sampler2D shape;
  uniform float reach;
  uniform float texel;
  void main() {
    vec4 s = texture2D(shape, at);
    float x = texture2D(shape, at + vec2(texel, 0.0)).r - texture2D(shape, at - vec2(texel, 0.0)).r;
    float y = texture2D(shape, at + vec2(0.0, texel)).r - texture2D(shape, at - vec2(0.0, texel)).r;
    vec3 n = normalize(vec3(-x, -y, 4.0 * texel * reach));
    gl_FragColor = vec4(s.r, n.xy, s.g);
  }
`;

/** red: sun. green: open sky. blue: glow of the pools. alpha: how deep in a hole. */
const LIGHT = `
  varying vec2 at;
  uniform sampler2D shape;
  uniform sampler2D facing;
  uniform float reach;
  uniform float texel;
  uniform vec3 sun;
  float tallAt(vec2 off) { return textureLod(shape, at + off / (2.0 * reach), 0.0).a; }
  void main() {
    vec4 s = textureLod(shape, at, 0.0);
    vec2 slope = textureLod(facing, at, 0.0).yz;
    vec3 n = vec3(slope, sqrt(max(1.0 - dot(slope, slope), 0.0)));
    float step_ = 2.0 * reach * texel;
    vec2 way = normalize(sun.xy);
    float rise = sun.z / length(sun.xy), lit = 1.0, t = step_ * 1.5;
    for (int i = 0; i < 44; i++) {
      lit = min(lit, 0.5 + (s.r + 0.01 + t * rise - tallAt(way * t)) / (t * 0.11 + 0.01));
      t += max(step_, t * 0.12);
    }
    float open = 0.0;
    for (int i = 0; i < 9; i++) {
      float a = (float(i) + 0.35) * 0.6981317, most = 0.0, far_ = step_ * 1.5;
      vec2 d = vec2(cos(a), sin(a));
      for (int k = 0; k < 6; k++) {
        most = max(most, (tallAt(d * far_) - s.r - 0.01) / far_);
        far_ = far_ * 2.1 + step_;
      }
      open += 1.0 - most / sqrt(1.0 + most * most);
    }
    // The pools light what faces them
    float e = max(0.25, step_ * 2.0) / (2.0 * reach);
    vec2 to = vec2(textureLod(shape, at + vec2(e, 0.0), 0.0).g - textureLod(shape, at - vec2(e, 0.0), 0.0).g, textureLod(shape, at + vec2(0.0, e), 0.0).g - textureLod(shape, at - vec2(0.0, e), 0.0).g);
    vec3 toward = normalize(vec3(-to / max(length(to), 1e-4), 0.30));
    float near_ = max(s.g, 0.0);
    float glow = (0.22 + 0.78 * max(dot(n, toward), 0.0)) / (1.0 + near_ * near_ * 0.55) * (1.0 - 0.75 * s.b * smoothstep(0.0, 1.5, near_));
    gl_FragColor = vec4(smoothstep(0.0, 1.0, lit), open / 9.0, glow, s.b);
  }
`;

/** Cheese close up, a square that repeats: which way it faces, its bumps, and its pores. */
const DETAIL = `
  varying vec2 at;
  uniform float texel;
  float hash_(vec2 p, float n) { p = mod(p, n); vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float smooth_(vec2 p, float n) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash_(i, n), hash_(i + vec2(1.0, 0.0), n), f.x), mix(hash_(i + vec2(0.0, 1.0), n), hash_(i + vec2(1.0, 1.0), n), f.x), f.y);
  }
  /** Round pits of all sizes. */
  float pits(vec2 p, float n, float amount) {
    vec2 i = floor(p), f = fract(p);
    float deep = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 c = vec2(float(x), float(y)), id = i + c;
      if (hash_(id + 3.0, n) > amount) continue;
      float r = mix(0.08, 0.40, pow(hash_(id + 11.0, n), 2.5));
      vec2 o = c + 0.5 + (vec2(hash_(id + 5.0, n), hash_(id + 7.0, n)) - 0.5) * 0.7 - f;
      deep = max(deep, (1.0 - smoothstep(0.72, 1.0, length(o) / r)) * (0.5 + r));
    }
    return deep;
  }
  vec2 heightAt(vec2 p) {
    float h = smooth_(p * 6.0, 6.0) * 0.30 + smooth_(p * 13.0 + 3.0, 13.0) * 0.24 + smooth_(p * 29.0, 29.0) * 0.16;
    h += smooth_(p * 61.0, 61.0) * 0.10 + smooth_(p * 127.0, 127.0) * 0.07 + smooth_(p * 256.0, 256.0) * 0.045;
    float hole = max(max(pits(p * 9.0, 9.0, 0.34), pits(p * 23.0 + 5.0, 23.0, 0.40) * 0.6), pits(p * 57.0, 57.0, 0.42) * 0.32);
    return vec2(h - hole * 0.55, hole);
  }
  void main() {
    vec2 c = heightAt(at);
    float x = heightAt(at + vec2(texel, 0.0)).x - heightAt(at - vec2(texel, 0.0)).x;
    float y = heightAt(at + vec2(0.0, texel)).x - heightAt(at - vec2(0.0, texel)).x;
    vec3 n = normalize(vec3(-x, -y, texel * 26.0));
    gl_FragColor = vec4(n.xy * 0.5 + 0.5, clamp(c.x * 0.9 + 0.2, 0.0, 1.0), clamp(c.y * 1.3, 0.0, 1.0));
  }
`;

/** Cheese in the light of this place. Ground and stones share it. */
export const CHEESE_GLSL = `
  const vec3 SUNLIGHT = vec3(1.50, 1.20, 0.90);

  float shine(vec3 n, vec3 v, vec3 l, float rough) {
    vec3 h = normalize(v + l);
    float a = rough * rough, a2 = a * a, nh = max(dot(n, h), 0.0), nl = max(dot(n, l), 0.0), nv = max(dot(n, v), 0.02);
    float d = nh * nh * (a2 - 1.0) + 1.0, k = (rough + 1.0) * (rough + 1.0) * 0.125;
    return a2 / (3.14159 * d * d) * 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)) * (0.045 + 0.955 * pow(1.0 - max(dot(v, h), 0.0), 5.0)) * nl;
  }

  /** @param lit sun, open sky and glow of the pools that reach here. */
  vec3 cheese(vec3 base, vec3 n, vec3 v, vec3 lit, float rough) {
    float facing = dot(n, sunDirection);
    vec3 c = base * SUNLIGHT * max(facing, 0.0) * lit.x * 0.3183 * 1.9;
    // Light goes into cheese and comes out again a little farther on, redder
    c += base * vec3(1.0, 0.30, 0.03) * SUNLIGHT * max((facing + 0.45) / 1.45, 0.0) * mix(lit.x, sqrt(lit.x), 0.8) * 0.16;
    c += base * mix(vec3(0.12, 0.05, 0.07), vec3(0.20, 0.14, 0.36), 0.5 + 0.5 * n.z) * lit.y * 1.25;
    c += base * vec3(1.05, 0.40, 0.045) * lit.z;
    c += SUNLIGHT * shine(n, v, sunDirection, rough) * lit.x;
    // The sky, faintly mirrored in the wax
    float edge = 1.0 - max(dot(n, v), 0.0);
    edge *= edge * edge * edge * edge;
    c += vec3(0.25, 0.085, 0.215) * (0.03 + 0.55 * edge) * lit.y * (1.0 - rough);
    return c;
  }

  uniform sampler2D lampLight;
  /** What the lamps on the masts, the strips along the field's walls, the store and the pit throw on the ground. */
  vec3 fieldLight(vec2 p) {
    vec3 c = textureLod(lampLight, p / ${number(2 * NEAR)} + 0.5, 0.0).rgb;
    c *= c * 2.0;
    if (show.x + show.y > 0.0) {
      // The ends flash after a match, and the lamps on the masts with them
      vec2 far_ = max(abs(p) - vec2(2.6, 2.2), 0.0), off = abs(p) - vec2(1.86);
      float from = length(max(off, 0.0));
      vec3 end = p.x < 0.0 ? vec3(1.0, 0.055, 0.045) * show.x : vec3(0.04, 0.20, 1.0) * show.y;
      c += (vec3(1.0, 0.07, 0.05) * show.x + vec3(0.05, 0.22, 1.0) * show.y) * 0.22 * exp(-dot(far_, far_) / 9.0);
      c += 0.011 / (0.016 + from * from) * end * smoothstep(-0.25, 0.25, off.x - off.y) * exp(-from * 0.9);
    }
    return c;
  }
`;

/** The same light, worked out once for each spot of ground near the field. */
const LAMPS = `
  varying vec2 at;
  ${STORE_LIGHT_GLSL}
  void main() {
    vec2 p = (at * 2.0 - 1.0) * ${number(NEAR)};
    vec2 far_ = max(abs(p) - vec2(2.6, 2.2), 0.0);
    vec3 c = vec3(1.0, 0.74, 0.46) * 0.32 * exp(-dot(far_, far_) / 7.0);
    vec2 off = abs(p) - vec2(1.86);
    float from = length(max(off, 0.0));
    vec3 end = p.x < 0.0 ? vec3(1.0, 0.055, 0.045) : vec3(0.04, 0.20, 1.0);
    c += 0.011 / (0.016 + from * from) * mix(vec3(0.55, 0.30, 0.08), end, smoothstep(-0.25, 0.25, off.x - off.y)) * exp(-from * 0.9);
    // What falls out of the store
    vec2 shop = p - vec2(${number(SHOP.x)}, ${number(SHOP.y)}), front = vec2(${number(Math.cos(SHOP.turn))}, ${number(
      Math.sin(SHOP.turn)
    )});
    vec2 street = vec2(dot(shop, vec2(-front.y, front.x)), dot(shop, front) - ${number(SHOP.depth / 2)});
    vec2 near_ = street - vec2(0.0, 1.1);
    c += vec3(1.0, 0.60, 0.30) * (1.05 * storeLight(street) + 0.30 * exp(-dot(near_, near_) / 6.0)) * smoothstep(-0.1, 0.2, street.y);
    // And the work light in the pit
    vec2 pit = p - vec2(${number(PIT.x + 0.7 * Math.cos(PIT.turn))}, ${number(PIT.y + 0.7 * Math.sin(PIT.turn))});
    c += vec3(1.0, 0.80, 0.56) * 0.55 * exp(-dot(pit, pit) / 1.9);
    gl_FragColor = vec4(sqrt(c * 0.5), 1.0);
  }
`;

const GROUND_FRAGMENT = `
  uniform float time;
  uniform sampler2D nearFacing;
  uniform sampler2D nearLight;
  uniform sampler2D farFacing;
  uniform sampler2D farLight;
  uniform sampler2D detail;
  uniform sampler2D fieldShadow;
  uniform mat4 fieldShadowMatrix;
  uniform float fieldShadowOn;
  /** How many dots the pictures of the light have for each meter. */
  uniform float nearDots;
  uniform float farDots;
  varying vec3 vPlace;
  varying vec3 vWorld;
  varying vec3 vEye;
  #include <packing>
  ${HEAVEN_GLSL}
  ${CHEESE_GLSL}

  /** Smooth lumps out of the same picture: its pits filled in. (coarse: how far apart two pixels are, m.) */
  float flow(vec2 p, float coarse) {
    vec4 s = textureLod(detail, p, max(3.0 + log2(coarse * 80.0), 1.3));
    return clamp((s.b + s.a * 0.38 - 0.30) * 1.7, 0.0, 1.0);
  }

  float shadowOfField() {
    if (fieldShadowOn < 0.5) return 1.0;
    vec3 s = (fieldShadowMatrix * vec4(vWorld, 1.0)).xyz;
    vec2 edge = min(s.xy, 1.0 - s.xy);
    if (min(edge.x, edge.y) <= 0.0 || s.z > 1.0) return 1.0;
    vec4 near_ = vec4(
      unpackRGBAToDepth(textureLod(fieldShadow, s.xy + vec2(-0.0020, -0.0008), 0.0)), unpackRGBAToDepth(textureLod(fieldShadow, s.xy + vec2(0.0008, -0.0020), 0.0)),
      unpackRGBAToDepth(textureLod(fieldShadow, s.xy + vec2(0.0020, 0.0008), 0.0)), unpackRGBAToDepth(textureLod(fieldShadow, s.xy + vec2(-0.0008, 0.0020), 0.0))
    );
    return mix(1.0, dot(step(vec4(s.z - 0.002), near_), vec4(0.25)), smoothstep(0.0, 0.06, min(edge.x, edge.y)));
  }

  void main() {
    vec2 p = vPlace.xy;
    vec3 way = vPlace - vEye;
    float dist = length(way);
    vec3 v = -way / dist;
    vec3 gx = dFdx(vPlace), gy = dFdy(vPlace);
    float coarse = max(length(gx.xy), length(gy.xy));
    // The sharp picture near the field, the coarse one farther out. Only in between it needs both
    float far_ = smoothstep(${number(NEAR - 2.5)}, ${number(NEAR - 0.6)}, max(abs(p.x), abs(p.y)));
    vec4 facing = vec4(0.0), light = vec4(0.0);
    if (far_ < 1.0) {
      vec2 q = p / ${number(2 * NEAR)} + 0.5;
      facing = textureLod(nearFacing, q, 0.0) * (1.0 - far_);
      light = textureLod(nearLight, q, max(log2(coarse * nearDots) - 1.0, 0.0)) * (1.0 - far_);
    }
    if (far_ > 0.0) {
      vec2 q = p / ${number(2 * FAR)} + 0.5;
      facing += textureLod(farFacing, q, 0.0) * far_;
      light += textureLod(farLight, q, max(log2(coarse * farDots) - 1.0, 0.0)) * far_;
    }

    // The same square of cheese three times over, at sizes that never line up
    vec4 fine = texture2D(detail, p * 0.83), mid = texture2D(detail, mat2(0.866, 0.5, -0.5, 0.866) * p * 0.236 + 0.3);
    vec4 wide = texture2D(detail, mat2(0.5, 0.866, -0.866, 0.5) * p * 0.057 + 0.7);
    float soft = 1.0 - smoothstep(6.0, 26.0, dist), pool = facing.a;
    vec2 slope = facing.yz;
    // Seen from above it would be drawn out on a steep side: look at that from the front
    float steep = smoothstep(0.25, 0.50, length(slope));
    if (steep > 0.0) {
      vec2 w = pow(abs(slope), vec2(3.0));
      w /= w.x + w.y;
      fine = mix(fine, textureGrad(detail, vPlace.yz * 0.83, gx.yz * 0.83, gy.yz * 0.83) * w.x + textureGrad(detail, vPlace.xz * 0.83, gx.xz * 0.83, gy.xz * 0.83) * w.y, steep);
      mid = mix(mid, textureGrad(detail, vPlace.yz * 0.236, gx.yz * 0.236, gy.yz * 0.236) * w.x + textureGrad(detail, vPlace.xz * 0.236, gx.xz * 0.236, gy.xz * 0.236) * w.y, steep);
    }
    vec2 bumps = (fine.xy * 2.0 - 1.0) * 0.62 * soft + (mid.xy * 2.0 - 1.0) * 0.50 + (wide.xy * 2.0 - 1.0) * 0.16;
    vec3 n = vec3(slope, sqrt(max(1.0 - dot(slope, slope), 0.02)));
    n = normalize(n + vec3(bumps, 0.0) * (1.0 - 0.6 * light.a) * smoothstep(-0.1, 0.3, pool));

    float aged = smoothstep(0.30, 0.72, wide.b * 0.65 + mid.b * 0.35);
    vec3 base = mix(vec3(0.80, 0.42, 0.045), vec3(0.93, 0.65, 0.18), aged);
    base = mix(base, vec3(0.95, 0.76, 0.34), smoothstep(0.80, 0.99, n.z) * 0.30 * mid.b);
    base *= 0.66 + 0.55 * mix(0.55, fine.b, soft) * (0.7 + 0.5 * mid.b);
    float pores = max(fine.a * soft, mid.a * 0.85);
    base = mix(base, base * vec3(0.55, 0.36, 0.20), pores);
    base = mix(base, vec3(0.62, 0.20, 0.010), light.a * 0.80);
    // It has run, and is still wet, by the pools
    float wet = 1.0 - smoothstep(0.0, 1.1, pool + 0.35 * (mid.b - 0.5));
    base = mix(base, vec3(0.93, 0.42, 0.035), wet * 0.75);
    // Farther away its bumps are smaller than a pixel: duller, or it would glitter
    float rough = mix(mix(mix(0.50, 0.40, mid.b), 0.80, smoothstep(1.5, 9.0, dist)), 0.20, wet);

    float breath = 0.88 + 0.12 * sin(time * 0.9 + p.x * 0.35) * sin(time * 0.53 + p.y * 0.3);
    vec3 lit = vec3(light.r * shadowOfField(), light.g * (1.0 - 0.45 * pores), light.b * breath * (1.0 - 0.4 * pores));
    vec3 c = cheese(base, n, v, lit, rough);
    if (far_ < 1.0) c += base * fieldLight(p) * light.g;

    if (pool < 0.10) {
      // Molten: slow currents carry a skin that cools, tears open and glows
      vec2 drift = vec2(time * 0.010, -time * 0.007);
      vec2 bend = vec2(flow(p * 0.045 + drift, coarse), flow(mat2(0.6, 0.8, -0.8, 0.6) * p * 0.061 - drift * 1.6 + 0.35, coarse)) - 0.5;
      float s = flow(mat2(0.9, 0.44, -0.44, 0.9) * p * vec2(0.050, 0.085) + bend * 0.32 + drift * 0.8, coarse);
      float t = flow(p * vec2(0.13, 0.10) + bend * 0.45 - drift * 0.5 + 0.6, coarse);
      float skin = smoothstep(0.36, 0.66, s * 0.7 + t * 0.3);
      float crack = pow(1.0 - abs(2.0 * smoothstep(0.34, 0.70, t) - 1.0), 5.0);
      float hot = clamp((1.0 - skin) * 0.85 + crack * 0.5, 0.0, 1.0) * breath;
      vec3 m = normalize(vec3(bend * mix(0.25, 0.7, skin) + vec2(s - 0.5, t - 0.5) * 0.35 * skin, 1.0));
      vec3 melt = mix(vec3(1.05, 0.38, 0.022), vec3(2.15, 1.02, 0.115), hot * hot * (3.0 - 2.0 * hot));
      vec3 r = reflect(-v, m);
      r.z = abs(r.z);
      float edge = 0.04 + 0.96 * pow(1.0 - max(dot(m, v), 0.0), 5.0);
      melt = mix(melt, min(heaven(vPlace, r, 3.0), vec3(3.0)), edge * 0.55);
      melt += SUNLIGHT * shine(m, v, sunDirection, 0.16) * light.r * 0.7;
      // White hot where it touches the bank
      melt += vec3(1.3, 0.62, 0.09) * exp(-pow((pool + 0.02) / 0.05, 2.0)) * mix(1.0, 0.2, smoothstep(5.0, 22.0, dist));
      c = mix(melt, c, smoothstep(-0.02, 0.06, pool));
    }

    if (dist > 14.0) c = mix(c, haze(-v), (1.0 - exp((14.0 - dist) / 150.0)) * 0.62);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** For a vertex shader: how high the ground is (the middle of what is around a corner, as the ground itself is drawn). */
export const HIGH_GLSL = `
  uniform sampler2D nearFacing;
  uniform sampler2D farFacing;
  uniform float spread;
  float highAt(vec2 p) {
    float far_ = smoothstep(${number(NEAR - 2.5)}, ${number(NEAR - 0.6)}, max(abs(p.x), abs(p.y)));
    return mix(
      textureLod(nearFacing, p / ${number(2 * NEAR)} + 0.5, 0.0).r,
      textureLod(farFacing, p / ${number(2 * FAR)} + 0.5, 0.0).r,
      far_
    );
  }
  float groundAt(vec2 p) {
    // (A hole's side is steeper than the corners are close, and would get teeth)
    vec2 out_ = p * spread, side = vec2(-out_.y, out_.x) * 0.6;
    return 0.2 * (highAt(p) + highAt(p + out_) + highAt(p - out_) + highAt(p + side) + highAt(p - side));
  }
`;

export type GroundQuality = {
  /** Dots across the picture of what is near, and of the rest. */
  near: number;
  far: number;
  /** How many corners around, and how much closer each ring of them is than the one outside it. */
  around: number;
  rings: number;
};

export default class Ground {
  readonly group = new THREE.Group();
  private material: THREE.ShaderMaterial;
  /** Done when its shape and light are worked out. */
  readonly ready: Promise<void>;
  /** For whatever else is made of cheese, or stands on it. */
  readonly uniforms: Record<string, THREE.IUniform>;
  private kept: THREE.WebGLRenderTarget[] = [];

  /** @param stones What stands on it: x, y, radius, height (m). */
  constructor(renderer: THREE.WebGLRenderer, heaven: Heaven, quality: GroundQuality, stones: THREE.Vector4[]) {
    const near = this.work(quality.near, NEAR, stones);
    const far = this.work(quality.far, FAR, stones);
    const detail = this.keep(
      new THREE.WebGLRenderTarget(1024, 1024, {
        ...SMALLER_TOO,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.RepeatWrapping,
        anisotropy: Math.min(4, renderer.capabilities.getMaxAnisotropy())
      })
    );
    const lamps = this.keep(new THREE.WebGLRenderTarget(quality.near / 2, quality.near / 2, { depthBuffer: false }));
    this.ready = paint(renderer, [
      ...near.passes,
      ...far.passes,
      { target: detail, shader: DETAIL, uniforms: { texel: 1 / 1024 } },
      { target: lamps, shader: LAMPS, uniforms: {} }
    ]).then(() => [near.shape, far.shape].forEach((target) => target.dispose()));
    this.uniforms = {
      ...heaven.uniforms,
      time: { value: 0 },
      nearFacing: { value: near.facing.texture },
      nearLight: { value: near.light.texture },
      farFacing: { value: far.facing.texture },
      farLight: { value: far.light.texture },
      detail: { value: detail.texture },
      lampLight: { value: lamps.texture },
      fieldShadow: { value: null },
      fieldShadowMatrix: { value: new THREE.Matrix4() },
      fieldShadowOn: { value: 0 },
      spread: { value: 0.6 * (((FAR - 1) / 1.3) ** (1 / quality.rings) - 1) },
      nearDots: { value: quality.near / (2 * NEAR) },
      farDots: { value: quality.far / (2 * FAR) }
    };
    this.material = new THREE.ShaderMaterial({
      fog: false,
      uniforms: this.uniforms,
      vertexShader: `
          uniform vec3 viewer;
          varying vec3 vPlace;
          varying vec3 vWorld;
          varying vec3 vEye;
          ${HIGH_GLSL}
          void main() {
            vPlace = vec3(position.xy, groundAt(position.xy));
            vEye = viewer;
            vec4 world = modelMatrix * vec4(vPlace, 1.0);
            vWorld = world.xyz;
            gl_Position = projectionMatrix * viewMatrix * world;
          }`,
      fragmentShader: GROUND_FRAGMENT
    });
    for (const slice of makeRings(quality.around, quality.rings)) {
      const mesh = new THREE.Mesh(slice, this.material);
      // After everything that may hide it, before the sky
      mesh.renderOrder = 900;
      this.group.add(mesh);
    }
  }

  /** @param sun The light over the field, whose shadows reach past its walls. */
  update(seconds: number, sun: THREE.DirectionalLight | null) {
    this.uniforms.time.value = seconds;
    const map = sun?.shadow.map?.texture ?? null;
    this.uniforms.fieldShadow.value = map;
    this.uniforms.fieldShadowOn.value = map === null ? 0 : 1;
    // (Not a copy: the shadows are drawn after this)
    if (sun !== null) this.uniforms.fieldShadowMatrix.value = sun.shadow.matrix;
  }

  dispose() {
    this.kept.forEach((target) => target.dispose());
    for (const mesh of this.group.children) (mesh as THREE.Mesh).geometry.dispose();
    this.material.dispose();
  }

  private keep(target: THREE.WebGLRenderTarget): THREE.WebGLRenderTarget {
    this.kept.push(target);
    return target;
  }

  /** What it takes to work out the shape of a square of ground, and the light on it. */
  private work(size: number, reach: number, stones: THREE.Vector4[]) {
    const list = Array.from({ length: MOST_STONES }, (_, i) => stones[i] ?? new THREE.Vector4(0, 0, 0, 0));
    const exact = { type: THREE.HalfFloatType, depthBuffer: false };
    const shape = new THREE.WebGLRenderTarget(size, size, exact);
    const facing = this.keep(new THREE.WebGLRenderTarget(size, size, exact));
    const light = this.keep(new THREE.WebGLRenderTarget(size, size, { ...SMALLER_TOO, anisotropy: 4 }));
    const texel = 1 / size;
    const passes: Pass[] = [
      { target: shape, shader: SHAPE, uniforms: { reach, stones: list } },
      { target: facing, shader: FACING, uniforms: { shape: shape.texture, reach, texel } },
      {
        target: light,
        shader: LIGHT,
        uniforms: { shape: shape.texture, facing: facing.texture, reach, texel, sun: SUN }
      }
    ];
    return { shape, facing, light, passes };
  }
}

const SMALLER_TOO = { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter };

/** A shader that works out a picture. */
type Pass = { target: THREE.WebGLRenderTarget; shader: string; uniforms: Record<string, unknown> };

const passMaterial = ({ shader, uniforms }: Pass) =>
  new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: shader,
    uniforms: Object.fromEntries(Object.entries(uniforms).map(([name, value]) => [name, { value }])),
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.NoBlending
  });

/** Something flat that fills the picture. */
function easel() {
  const quad = new THREE.Mesh<THREE.PlaneGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  return { quad, scene: new THREE.Scene().add(quad), camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
}

/** Works out one picture after the other. Their shaders get ready first, all of them at the same time and without holding up the page. */
async function paint(renderer: THREE.WebGLRenderer, passes: Pass[]) {
  const { quad, scene, camera } = easel();
  const materials = new Map<string, THREE.ShaderMaterial>();
  const waiting: Promise<unknown>[] = [];
  const before = renderer.getRenderTarget();
  for (const pass of passes) {
    if (materials.has(pass.shader)) continue;
    materials.set(pass.shader, (quad.material = passMaterial(pass)));
    renderer.setRenderTarget(pass.target); // The shader depends on what it draws on
    waiting.push(renderer.compileAsync(scene, camera));
  }
  renderer.setRenderTarget(before);
  await Promise.all(waiting);
  for (const pass of passes) {
    const material = (quad.material = materials.get(pass.shader)!);
    for (const [name, value] of Object.entries(pass.uniforms)) material.uniforms[name].value = value;
    material.uniformsNeedUpdate = true;
    inStrips(renderer, pass.target, scene, camera);
  }
  quad.geometry.dispose();
  materials.forEach((material) => material.dispose());
}

/** Runs a shader over a picture, right now. */
export function draw(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  shader: string,
  uniforms: Record<string, unknown>
): THREE.WebGLRenderTarget {
  const { quad, scene, camera } = easel();
  quad.material = passMaterial({ target, shader, uniforms });
  inStrips(renderer, target, scene, camera);
  quad.geometry.dispose();
  quad.material.dispose();
  return target;
}

/** One long job could make a slow graphics card give up. */
function inStrips(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  scene: THREE.Scene,
  camera: THREE.Camera
) {
  const STRIPS = 8;
  const mipmaps = target.texture.generateMipmaps;
  const before = { target: renderer.getRenderTarget(), clear: renderer.autoClear };
  renderer.autoClear = false;
  target.scissorTest = true;
  for (let i = 0; i < STRIPS; i++) {
    target.scissor.set(0, Math.floor((i * target.height) / STRIPS), target.width, Math.ceil(target.height / STRIPS));
    target.texture.generateMipmaps = mipmaps && i === STRIPS - 1;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.getContext().flush();
  }
  target.scissorTest = false;
  renderer.setRenderTarget(before.target);
  renderer.autoClear = before.clear;
}

/** The ground is cut into this many slices, like a cake, and each once across (m from the middle). Those behind the camera aren't drawn. */
const SLICES = 8;
const CUT = 9;
/** The deepest and the highest place there is (m). */
const [LOWEST, HIGHEST] = [-16, 8];

/** From here on there are half as many corners around, and rings farther apart: seen from the field they would be thinner than a dot (m). */
const FAR_RINGS = 22;

/** Rings of corners around the field, wider apart the farther out: near things need more of them. */
export function makeRings(around: number, rings: number): THREE.BufferGeometry[] {
  const FROM = 1.3;
  const END = FAR - 1;
  // (Even, so that the first ring with fewer corners has each of them across from one)
  const near = 2 * Math.round((rings * Math.log(FAR_RINGS / FROM)) / Math.log(END / FROM) / 2);
  const all = near + Math.round((rings - near) * 0.55);
  const radius = (i: number) =>
    i <= near ? FROM * (FAR_RINGS / FROM) ** (i / near) : FAR_RINGS * (END / FAR_RINGS) ** ((i - near) / (all - near));
  const amount = (i: number) => (i <= near ? around : around / 2);
  const first = (i: number) => (i <= near ? i * around : (near + 1) * around + ((i - near - 1) * around) / 2);
  const position = new Float32Array(first(all + 1) * 3);
  const slices: number[][] = Array.from({ length: 2 * SLICES }, () => []);
  for (let i = 0; i <= all; i++) {
    const r = radius(i);
    const n = amount(i);
    for (let j = 0; j < n; j++) {
      const a = ((j + (i % 2) / 2) / n) * Math.PI * 2;
      position.set([r * Math.cos(a), r * Math.sin(a), 0], (first(i) + j) * 3);
      if (i === all) continue;
      const index = slices[Math.floor((j / n) * SLICES) + (r < CUT ? 0 : SLICES)];
      const here = first(i) + j;
      const next = first(i) + ((j + 1) % n);
      const out = first(i + 1);
      if (amount(i + 1) < n) {
        const over = out + (j >> 1);
        index.push(here, over, next);
        if (j % 2 === 1) index.push(next, over, out + (((j >> 1) + 1) % (n / 2)));
      } else if (i % 2 === 0) index.push(here, out + j, next, next, out + j, out + ((j + 1) % n));
      else index.push(here, out + j, out + ((j + 1) % n), here, out + ((j + 1) % n), next);
    }
  }
  const corners = new THREE.BufferAttribute(position, 3);
  return slices.map((index) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", corners);
    geometry.setIndex(index);
    const box = new THREE.Box3();
    for (const k of index) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(corners, k));
    box.min.z = LOWEST;
    box.max.z = HIGHEST;
    geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    return geometry;
  });
}
