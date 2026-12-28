// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";

/**
 * CheeseScope's 3D backdrop: the field stands on a small moon made of cheese, under a purple night sky. A chopped
 * cheese the size of a planet rises behind it, with a green ring. Everything is drawn in code (no image files):
 *
 *  - Dome: the night sky, stars, a soft band of nebula and the planet.
 *  - Ground: flat around the field, then curving away like a small moon. Its holes are real round pits, worked out per
 *    pixel (where the view ray hits the inside of a ball), so they have depth and shadows without any extra geometry.
 *
 * Nothing moves, so offline renders come out the same every time. Built in WPILib coordinates (Z up, field center at the
 * origin); add `group` to the Z-up group. The planet is toward +Y, behind the field from the default camera.
 */

/** Toward the light: over the left shoulder of the default camera, which also lights the planet. FieldLook uses it too. */
export const LIGHT_DIR = new THREE.Vector3(-0.8, -0.5, 0.85).normalize();
/** Where the planet is in the sky, and how big (radius, radians). */
const PLANET_DIR = new THREE.Vector3(0.46, 1, -0.04).normalize();
const PLANET_RADIUS = 0.115;
/** The ground is flat this far out (m, an FRC field fits), then falls away like a ball of this radius. */
const FLAT_RADIUS = 11;
const MOON_RADIUS = 150;
const GROUND_REACH = 95;
const GROUND_Z = -0.03;

const COMMON_GLSL = `
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  vec3 hash33(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
               mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float vnoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    vec2 s = vec2(37.0, 17.0) * i.z;
    float a = mix(mix(hash12(i.xy + s), hash12(i.xy + s + vec2(1.0, 0.0)), u.x),
                  mix(hash12(i.xy + s + vec2(0.0, 1.0)), hash12(i.xy + s + vec2(1.0, 1.0)), u.x), u.y);
    s += vec2(37.0, 17.0);
    float b = mix(mix(hash12(i.xy + s), hash12(i.xy + s + vec2(1.0, 0.0)), u.x),
                  mix(hash12(i.xy + s + vec2(0.0, 1.0)), hash12(i.xy + s + vec2(1.0, 1.0)), u.x), u.y);
    return mix(a, b, u.z);
  }

  /** Sky without stars or planet, linear. The glow sits on the horizon, which is below eye level on a small moon. */
  vec3 skyColor(vec3 v) {
    float h = v.z + 0.13;
    vec3 c = mix(vec3(0.115, 0.047, 0.19), vec3(0.036, 0.016, 0.088), smoothstep(0.0, 0.26, h));
    c = mix(c, vec3(0.0105, 0.006, 0.03), smoothstep(0.16, 0.75, h));
    c += vec3(0.17, 0.055, 0.16) * exp(-max(h, 0.0) * 17.0);
    return c;
  }

  vec3 filmic(vec3 x) {
    // ACES (Narkowicz)
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }
`;

const DOME_GLSL = `
  uniform vec3 planetDir;
  uniform float planetRadius;
  varying vec3 vDir;

  /** Round stars about a pixel wide, however large the view is. */
  vec3 stars(vec3 v, float scale, float amount, float px) {
    vec3 p = v * scale;
    vec3 cell = floor(p);
    vec3 r = hash33(cell);
    if (r.x > amount) return vec3(0.0);
    vec3 at = cell + 0.5 + (r.yzx - 0.5) * 0.6;
    float d = length(p - at) / scale;
    float size = px * (0.75 + 1.3 * r.y * r.y);
    float bright = 0.25 + 1.5 * r.z * r.z * r.z;
    vec3 tint = mix(vec3(0.8, 0.72, 1.0), vec3(1.0, 0.94, 0.82), step(0.5, fract(r.z * 7.0)));
    return tint * bright * (1.0 - smoothstep(size * 0.35, size, d));
  }

  /** A chopped cheese as a planet. q: position on its disc (1 = the edge). Returns color and how solid it is. */
  vec4 planet(vec2 q, float px) {
    // The axis leans toward us and to the side, so the fillings and the ring show as curves
    const vec3 axis = vec3(0.2517, 0.9210, 0.2972);
    const vec3 light = vec3(-0.5774, 0.5774, 0.5774);
    float d2 = dot(q, q);
    vec4 result = vec4(0.0);

    if (d2 < 1.1) {
      float z = sqrt(max(1.0 - d2, 0.0));
      vec3 n = vec3(q, z);
      float lat = dot(n, axis);
      vec3 e1 = normalize(cross(vec3(0.0, 0.0, 1.0), axis));
      vec3 e2 = cross(axis, e1);
      float lon = atan(dot(n, e1), dot(n, e2));
      float aa = px * 1.5;

      // From the bottom up: bun, lettuce, chopped meat, melted cheese running over it, toasted bun with sesame
      vec3 bun = mix(vec3(0.72, 0.36, 0.13), vec3(0.5, 0.19, 0.06), smoothstep(0.3, 1.0, lat + 0.12 * vnoise(vec2(lon * 3.0, lat * 5.0))));
      vec3 c = vec3(0.78, 0.45, 0.2);
      float lettuce = -0.30 + 0.035 * sin(lon * 17.0) + 0.02 * sin(lon * 31.0 + 1.0);
      c = mix(c, vec3(0.2, 0.56, 0.13) * (0.8 + 0.35 * sin(lon * 34.0)), smoothstep(lettuce - aa, lettuce + aa, lat));
      float lumps = vnoise(vec2(lon * 13.0, lat * 26.0));
      c = mix(c, mix(vec3(0.16, 0.06, 0.035), vec3(0.4, 0.19, 0.1), lumps), smoothstep(-0.2 - aa, -0.2 + aa, lat + 0.03 * lumps));
      float run = 0.5 + 0.5 * sin(lon * 7.0 + 1.6 * sin(lon * 3.0));
      float drip = 0.03 - 0.2 * run * run * run;
      c = mix(c, vec3(0.98, 0.58, 0.06), smoothstep(drip - aa, drip + aa, lat));
      float crust = 0.17 + 0.012 * sin(lon * 9.0);
      c = mix(c, bun, smoothstep(crust - aa, crust + aa, lat));
      // Sesame seeds on the top bun, spread evenly around the axis
      vec2 top = vec2(dot(n, e1), dot(n, e2)) * 6.5;
      vec2 cell = floor(top);
      vec2 seedAt = cell + 0.5 + (vec2(hash12(cell), hash12(cell + 7.3)) - 0.5) * 0.5;
      vec2 seed = top - seedAt;
      float turn = hash12(cell + 3.1) * 6.2832;
      seed = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * seed;
      float seedShape = 1.0 - smoothstep(0.8, 1.0, length(seed * vec2(1.0, 1.9)) / 0.2);
      c = mix(c, vec3(0.95, 0.82, 0.56), seedShape * step(dot(seedAt, seedAt), 34.0) * step(0.0, lat)); // none near its rim

      // Light from the upper left, a purple night side, and a thin glow around the edge
      float day = smoothstep(-0.18, 0.75, dot(n, light));
      c *= mix(vec3(0.075, 0.04, 0.16), vec3(1.05, 0.95, 0.85), day);
      c += vec3(0.42, 0.26, 0.72) * pow(1.0 - z, 3.5) * (0.12 + 0.5 * day);
      result = vec4(c, 1.0 - smoothstep(1.0 - px * 2.2, 1.0, sqrt(d2)));
    }

    // The ring lies in the plane across the axis; the planet hides its far side
    float zr = -(q.x * axis.x + q.y * axis.y) / axis.z;
    float rho = sqrt(d2 + zr * zr);
    float edge = px * 4.0;
    float band = smoothstep(1.42 - edge, 1.42 + edge, rho) * (1.0 - smoothstep(2.12 - edge, 2.12 + edge, rho));
    float gap = smoothstep(0.018, 0.018 + edge, abs(rho - 1.83));
    float grooves = 0.82 + 0.18 * sin(rho * 62.0) * (1.0 - smoothstep(0.05, 0.16, edge));
    vec3 ring = mix(vec3(0.21, 0.67, 0.16), vec3(0.4, 0.2, 0.85), smoothstep(1.8, 1.86, rho)) * grooves;
    // The planet's shadow on the ring behind it
    vec3 at = vec3(q, zr);
    float along = dot(at, light);
    float shadow = along < 0.0 ? smoothstep(0.9, 1.05, length(at - light * along)) : 1.0;
    ring *= 0.22 + 0.78 * shadow;
    float show = band * mix(0.35, 1.0, gap) * 0.93;
    if (d2 < 1.0 && zr < sqrt(1.0 - d2)) show *= 1.0 - result.a;
    float solid = show + result.a * (1.0 - show);
    return vec4((ring * show + result.rgb * result.a * (1.0 - show)) / max(solid, 1e-4), solid);
  }

  void main() {
    vec3 v = normalize(vDir);
    float px = max(length(fwidth(v)), 1e-5);
    vec3 c = skyColor(v);

    // Nebula: one soft band across the sky, purple with a breath of green
    float across = dot(v, normalize(vec3(0.35, 0.3, 0.88)));
    float cloud = vnoise3(v * 4.0 + 3.0) * 0.55 + vnoise3(v * 9.0) * 0.3 + vnoise3(v * 21.0) * 0.15;
    float veil = exp(-pow((across - 0.12) / 0.3, 2.0)) * smoothstep(0.36, 0.78, cloud);
    c += veil * mix(vec3(0.05, 0.016, 0.095), vec3(0.012, 0.05, 0.03), smoothstep(0.45, 0.75, vnoise3(v * 3.0 + 9.0)));

    float up = smoothstep(-0.1, 0.12, v.z);
    c += (stars(v, 42.0, 0.2, px) + stars(v, 90.0, 0.13, px) * 0.6) * up;

    float facing = dot(v, planetDir);
    if (facing > 0.5) {
      vec3 right = normalize(cross(planetDir, vec3(0.0, 0.0, 1.0)));
      vec3 above = cross(right, planetDir);
      vec2 q = vec2(dot(v, right), dot(v, above)) / facing / tan(planetRadius);
      float r = length(q);
      // Its light in the haze over the horizon
      c += vec3(0.13, 0.05, 0.16) * exp(-max(r - 0.9, 0.0) * 1.8) * 0.6;
      if (r < 2.3) {
        vec4 p = planet(q, px / planetRadius);
        // Low in the sky it sinks into the glow
        p.rgb = mix(p.rgb, skyColor(v), 0.32 * (1.0 - smoothstep(-0.1, 0.12, v.z)));
        c = mix(c, p.rgb, p.a);
      }
    }
    gl_FragColor = vec4(filmic(c), 1.0);
    #include <colorspace_fragment>
  }
`;

const GROUND_GLSL = `
  uniform vec3 lightDir;
  varying vec3 vPos;
  varying vec3 vCam;

  const vec3 LIGHT = vec3(0.52, 0.43, 0.33);
  const vec3 FILL = vec3(0.14, 0.1, 0.24);

  /** One size of holes. Cells are \`cell\` meters wide; at most one hole in each, never over a cell's edge. */
  vec4 holeAt(vec2 p, float cell, float turn, float amount, float seed) {
    mat2 m = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
    vec2 q = m * p / cell;
    vec2 id = floor(q);
    if (hash12(id + seed) > amount) return vec4(0.0);
    float radius = mix(0.12, 0.4, pow(hash12(id + seed + 5.7), 1.7));
    float room = 0.5 - radius * 1.14;
    vec2 at = id + 0.5 + (vec2(hash12(id + seed + 2.3), hash12(id + seed + 8.9)) * 2.0 - 1.0) * room;
    vec2 center = (at * cell) * m; // turned back
    radius *= cell;
    // None under the field or the tape next to it
    vec2 clear = abs(center) - vec2(3.7, 2.7);
    if (max(clear.x, clear.y) < radius * 1.2) return vec4(0.0);
    return vec4(center, radius, radius * mix(0.45, 0.85, hash12(id + seed + 4.4)));
  }

  /** Shading for a point on the flat surface, or inside the hole that is there. v: view direction, z along the surface's normal. */
  void hole(vec4 h, vec2 p, vec3 v, float fade, inout vec3 n, inout float lit, inout float depth, inout float rim) {
    if (h.z <= 0.0 || fade <= 0.0) return;
    vec2 d = p - h.xy;
    float r = length(d) / h.z;
    if (r > 1.14) return;
    if (r >= 1.0) {
      // The surface rounds over into the hole
      float bend = 1.0 - (r - 1.0) / 0.14;
      n = normalize(n + vec3(-d / h.z * bend * bend * 0.55 * fade, 0.0));
      rim = max(rim, bend * fade);
      return;
    }
    // The hole is part of a ball: find where this view ray hits its inside
    float ball = (h.z * h.z + h.w * h.w) / (2.0 * h.w);
    vec3 o = vec3(d, h.w - ball);
    float b = dot(o, v);
    float t = -b + sqrt(max(b * b - dot(o, o) + ball * ball, 0.0));
    vec3 at = o + v * t;
    vec3 inside = -at / ball;
    float down = clamp((ball - h.w - at.z) / h.w, 0.0, 1.0);
    // Lit if the way to the light leaves through the opening
    vec2 out2 = at.xy + lightDir.xy * (down * h.w / max(lightDir.z, 0.05));
    float open = 1.0 - smoothstep(0.86, 1.04, length(out2) / h.z);
    n = normalize(mix(n, inside, fade));
    lit = mix(lit, open, fade);
    depth = max(depth, down * fade);
  }

  void main() {
    vec2 p = vPos.xy;
    vec3 toP = vPos - vCam;
    float dist = length(toP);
    vec3 v = toP / dist;

    // The surface's own normal, and the view in its frame (the curve is gentle, so x and y can stay as they are)
    float r = length(p);
    vec3 up = normalize(vec3(p / max(r, 1e-3) * max(r - ${FLAT_RADIUS.toFixed(1)}, 0.0) / ${MOON_RADIUS.toFixed(
      1
    )}, 1.0));
    vec3 vLocal = normalize(vec3(v.xy, min(dot(v, up), -0.02)));
    float fw = max(length(dFdx(p)), length(dFdy(p))); // meters per pixel

    vec3 n = vec3(0.0, 0.0, 1.0);
    // Gentle lumps
    vec2 e = vec2(0.35, 0.0);
    float lump = vnoise(p * 0.22) + 0.35 * vnoise(p * 0.9);
    float lumpX = vnoise((p + e.xy) * 0.22) + 0.35 * vnoise((p + e.xy) * 0.9);
    float lumpY = vnoise((p + e.yx) * 0.22) + 0.35 * vnoise((p + e.yx) * 0.9);
    n = normalize(vec3(-(vec2(lumpX, lumpY) - lump) / e.x * 0.42, 1.0));

    float lit = 1.0, depth = 0.0, rim = 0.0;
    vec4 large = holeAt(p, 7.6, 0.5, 0.62, 11.0);
    float inLarge = large.z > 0.0 ? 1.0 - smoothstep(1.0, 1.14, length(p - large.xy) / large.z) : 0.0;
    hole(large, p, vLocal, 1.0, n, lit, depth, rim);
    if (inLarge <= 0.0) {
      vec4 mid = holeAt(p, 2.1, 1.3, 0.62, 23.0);
      float inMid = mid.z > 0.0 ? 1.0 - step(1.14, length(p - mid.xy) / mid.z) : 0.0;
      hole(mid, p, vLocal, 1.0 - smoothstep(0.08, 0.25, fw), n, lit, depth, rim);
      if (inMid <= 0.0) hole(holeAt(p, 0.62, 2.2, 0.55, 41.0), p, vLocal, 1.0 - smoothstep(0.015, 0.05, fw), n, lit, depth, rim);
    }

    vec3 cheese = mix(vec3(0.58, 0.385, 0.15), vec3(0.72, 0.54, 0.27), smoothstep(0.25, 0.8, vnoise(p * 0.35) * 0.65 + vnoise(p * 1.9) * 0.35));
    cheese = mix(cheese, vec3(0.84, 0.67, 0.38), rim * 0.5);
    cheese = mix(cheese, vec3(0.6, 0.3, 0.07), depth * 0.6);
    cheese *= 0.95 + 0.1 * vnoise(p * 60.0) * (1.0 - smoothstep(0.004, 0.012, fw));

    float day = max(dot(n, lightDir), 0.0) * lit;
    vec3 c = cheese * (LIGHT * day + FILL * (0.65 + 0.35 * n.z) * (1.0 - 0.55 * depth));
    // Warm light from the bulbs around the field
    vec2 away = max(abs(p) - vec2(4.9, 3.7), 0.0);
    c += cheese * vec3(1.0, 0.55, 0.22) * exp(-dot(away, away) / 7.0) * 0.3 * (1.0 - 0.6 * depth);
    // A waxy shine
    vec3 mirror = reflect(vLocal, n);
    c += LIGHT * pow(max(dot(mirror, lightDir), 0.0), 26.0) * 0.16 * lit;

    c = mix(c, skyColor(vec3(v.xy, -0.13)), (1.0 - exp(-max(dist - 9.0, 0.0) / 60.0)) * 0.8);
    gl_FragColor = vec4(filmic(c), 1.0);
    #include <colorspace_fragment>
  }
`;

export default class MoonArena {
  readonly group = new THREE.Group();
  /** The backdrop dome (own material, not tone mapped by the renderer). */
  readonly dome: THREE.Mesh;
  private fog = new THREE.Fog(0x4a2f66, 45, 220);

  constructor() {
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(450, 64, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { planetDir: { value: PLANET_DIR }, planetRadius: { value: PLANET_RADIUS } },
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: COMMON_GLSL + DOME_GLSL
      })
    );
    // Both are costly to shade, so they go last: only where nothing solid is in front of them
    this.dome.renderOrder = 1000;
    this.dome.frustumCulled = false;
    this.group.add(this.dome);

    const ground = new THREE.Mesh(
      makeGround(),
      new THREE.ShaderMaterial({
        fog: false,
        uniforms: { lightDir: { value: LIGHT_DIR } },
        vertexShader: `
          varying vec3 vPos;
          varying vec3 vCam;
          void main() {
            vPos = position;
            vCam = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: COMMON_GLSL + GROUND_GLSL
      })
    );
    ground.renderOrder = 900;
    ground.frustumCulled = false;
    this.group.add(ground);
  }

  /** The fog to put on the scene (light, so the field stays clear). */
  getFog(): THREE.Fog {
    return this.fog;
  }
}

/** A disc that is flat in the middle and then falls away, with rings that get wider farther out. */
function makeGround(): THREE.BufferGeometry {
  const segments = 128;
  const rings = 44;
  const position = [0, 0, GROUND_Z];
  const index: number[] = [];
  for (let i = 1; i <= rings; i++) {
    const r =
      i <= 4 ? (i / 4) * FLAT_RADIUS : FLAT_RADIUS + (GROUND_REACH - FLAT_RADIUS) * ((i - 4) / (rings - 4)) ** 1.6;
    const fall = Math.max(0, r - FLAT_RADIUS);
    for (let j = 0; j < segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      position.push(Math.cos(a) * r, Math.sin(a) * r, GROUND_Z - (fall * fall) / (2 * MOON_RADIUS));
      const at = 1 + (i - 1) * segments + j;
      const next = 1 + (i - 1) * segments + ((j + 1) % segments);
      if (i === 1) index.push(0, at, next);
      else index.push(at - segments, at, next, at - segments, next, next - segments);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}
