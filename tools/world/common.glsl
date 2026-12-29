// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

// What the three pictures share: which pixel this is, and noise. (world/noise.ts has the same noise, so the hills meet the ground.)
uniform vec2 size;
uniform vec2 corner;
uniform vec2 shift;
uniform float turn;
out vec4 result;

const float PI = 3.14159265;

/** Where this pixel is in the whole picture, 0 to 1. */
vec2 place() { return (corner + floor(gl_FragCoord.xy) + shift) / size; }

float hash1(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash1(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hash1(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec2 hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
vec3 hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }

float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(mix(hash1(i), hash1(i + vec3(1, 0, 0)), f.x), mix(hash1(i + vec3(0, 1, 0)), hash1(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash1(i + vec3(0, 0, 1)), hash1(i + vec3(1, 0, 1)), f.x), mix(hash1(i + vec3(0, 1, 1)), hash1(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
const mat3 TWIST = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64);
float fbm(vec3 p, int octaves) {
  float sum = 0.0, part = 0.5;
  for (int i = 0; i < octaves; i++) { sum += part * noise(p); p = TWIST * p * 2.03 + 1.7; part *= 0.5; }
  return sum / (1.0 - pow(0.5, float(octaves)));
}

/** The nearest two of a lot of points spread at random: distance to each, and a number of the nearest one's own. */
vec3 cells(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  float a = 9.0, b = 9.0, id = 0.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 c = vec3(x, y, z);
    vec3 at = c + hash3(i + c) - f;
    float d = dot(at, at);
    if (d < a) { b = a; a = d; id = hash1(i + c + 71.7); } else if (d < b) b = d;
  }
  return vec3(sqrt(a), sqrt(b), id);
}

float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }

/** How much light a rough surface throws from l to v (GGX). */
float shine(vec3 n, vec3 v, vec3 l, float rough, float f0) {
  vec3 h = normalize(v + l);
  float a = rough * rough, a2 = a * a;
  float nh = max(dot(n, h), 0.0), nl = max(dot(n, l), 0.0), nv = max(dot(n, v), 1e-3), vh = max(dot(v, h), 0.0);
  float d = nh * nh * (a2 - 1.0) + 1.0;
  float k = (rough + 1.0) * (rough + 1.0) / 8.0;
  float g = 1.0 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
  return a2 / (PI * d * d) * g * 0.25 * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * nl;
}
