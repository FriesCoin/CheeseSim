// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

// What is far away on the moon of cheese, all the way around: mesas full of holes, wedges the size of a hill, and falls of
// molten cheese. The picture is the inside of a cylinder around the field: across = the direction, up = height over distance.
// Same frame as the field: +X toward the blue wall, +Y away from the audience, +Z up, meters.
#include "common.glsl"

/** As in Moon.ts. */
const float FLAT = 11.0, MOON = 400.0;
const float LOW = -0.12, HIGH = 0.322;
const float EYE = 1.8;
/** From here out: what is nearer is real ground. */
const float FROM = 52.0, TO = 330.0;
const vec3 SUN = normalize(vec3(-0.80, -0.50, 0.50));
const vec3 SUNLIGHT = vec3(3.5, 2.95, 2.3);
const float DEG = PI / 180.0;

/** direction (deg), distance, half width, height | kind (0 mesa, 1 wedge), turned (deg), hole size, how far its fall reaches around (deg, 0 = none) */
const int HILLS = 27;
const vec4 WHERE[HILLS] = vec4[HILLS](
  vec4(119.0, 128.0, 25.0, 44.0), vec4(103.0, 158.0, 24.0, 49.0), vec4(137.0, 150.0, 34.0, 52.0), vec4(92.0, 98.0, 7.0, 13.0),
  vec4(152.0, 108.0, 17.0, 25.0), vec4(40.0, 122.0, 34.0, 27.0), vec4(26.0, 150.0, 31.0, 50.0), vec4(12.0, 108.0, 16.0, 27.0),
  vec4(-4.0, 142.0, 40.0, 38.0), vec4(-21.0, 118.0, 20.0, 35.0), vec4(-36.0, 158.0, 33.0, 47.0), vec4(-50.0, 112.0, 15.0, 19.0),
  vec4(168.0, 136.0, 24.0, 46.0), vec4(181.0, 104.0, 30.0, 20.0), vec4(194.0, 140.0, 27.0, 50.0), vec4(209.0, 112.0, 13.0, 25.0),
  vec4(222.0, 146.0, 32.0, 43.0), vec4(238.0, 110.0, 18.0, 23.0), vec4(252.0, 150.0, 36.0, 45.0), vec4(266.0, 118.0, 25.0, 23.0),
  vec4(281.0, 144.0, 28.0, 47.0), vec4(296.0, 104.0, 14.0, 22.0), vec4(306.0, 158.0, 30.0, 44.0), vec4(128.0, 88.0, 6.0, 10.0),
  vec4(56.0, 172.0, 24.0, 34.0), vec4(78.0, 176.0, 27.0, 33.0), vec4(2.0, 84.0, 6.5, 10.0));
const vec4 WHAT[HILLS] = vec4[HILLS](
  vec4(0.0, 0.0, 9.0, 17.0), vec4(0.0, 0.0, 11.0, 0.0), vec4(0.0, 0.0, 12.0, 0.0), vec4(0.0, 0.0, 4.5, 0.0),
  vec4(1.0, 250.0, 7.0, 0.0), vec4(1.0, 172.0, 8.0, 0.0), vec4(0.0, 0.0, 11.0, 0.0), vec4(0.0, 0.0, 7.0, 0.0),
  vec4(1.0, 148.0, 10.0, 0.0), vec4(0.0, 0.0, 8.0, 19.0), vec4(0.0, 0.0, 11.0, 0.0), vec4(0.0, 0.0, 6.0, 0.0),
  vec4(0.0, 0.0, 9.0, 0.0), vec4(1.0, 318.0, 7.0, 0.0), vec4(0.0, 0.0, 11.0, 15.0), vec4(0.0, 0.0, 6.0, 0.0),
  vec4(0.0, 0.0, 10.0, 0.0), vec4(0.0, 0.0, 7.0, 0.0), vec4(0.0, 0.0, 12.0, 14.0), vec4(1.0, 40.0, 7.0, 0.0),
  vec4(0.0, 0.0, 11.0, 0.0), vec4(0.0, 0.0, 6.0, 0.0), vec4(0.0, 0.0, 11.0, 0.0), vec4(0.0, 0.0, 4.0, 0.0),
  vec4(0.0, 0.0, 10.0, 0.0), vec4(0.0, 0.0, 10.0, 0.0), vec4(0.0, 0.0, 4.0, 0.0));

float ground(vec2 p) {
  float r = length(p), out_ = max(r - FLAT, 0.0);
  float h = -out_ * out_ / (2.0 * MOON);
  h += (fbm(vec3(p * 0.021, 2.0), 4) - 0.45) * 9.0 * smoothstep(30.0, 110.0, r);
  return h;
}

/** Round holes, as in a Swiss cheese: how far the nearest one is. */
float holes(vec3 p, float cell) {
  p /= cell;
  vec3 i = floor(p), f = fract(p);
  float d = 1.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 c = vec3(x, y, z), h = hash3(i + c);
    if (h.x < 0.22) continue;
    d = min(d, length(c + 0.18 + 0.64 * h.yzx - f) - mix(0.17, 0.50, h.z * h.z));
  }
  return d * cell;
}

/** x: distance. y: how deep in a hole (0 to 1). z: how much molten cheese. */
vec3 hill(vec3 p, int i, float close) {
  vec4 at = WHERE[i], kind = WHAT[i];
  vec2 middle = at.y * vec2(cos(at.x * DEG), sin(at.x * DEG));
  vec3 q = p - vec3(middle, -pow(at.y - FLAT, 2.0) / (2.0 * MOON) - 3.0);
  float tall = at.w + 3.0, d, fall = 0.0, seed = float(i) * 13.7;
  float far = max(length(q.xy) - at.z * 1.75, q.z - tall - 4.0);
  if (far > 7.0) return vec3(far - 3.0, 0.0, 0.0);
  if (kind.x < 0.5) {
    float a = atan(q.y, q.x);
    float bulge = noise(vec3(cos(a) * 1.5, sin(a) * 1.5, seed)) + 0.45 * noise(vec3(cos(a) * 4.5, sin(a) * 4.5, seed + 5.0));
    float up = clamp(q.z / tall, 0.0, 1.0);
    // Harder and softer layers
    float layer = noise(vec3(q.z * 0.30 + seed, 1.0, 1.0)) * 1.3;
    float wide = at.z * (0.62 + 0.42 * bulge) * (1.0 + 0.42 * pow(1.0 - up, 3.0)) + layer * (0.6 + 0.02 * at.z);
    // Rind that melted over the edge
    float drip = smoothstep(0.30, 0.85, noise(vec3(cos(a) * at.z * 0.30, sin(a) * at.z * 0.30, seed + 3.0)));
    wide += 1.9 * smoothstep(tall - 5.5 - 15.0 * drip, tall - 2.5 - 13.0 * drip, q.z);
    float top = tall - 3.2 * noise(vec3(q.xy * 0.09, seed)) + 0.0;
    d = smax(length(q.xy) - wide, q.z - top, 4.0);
    if (kind.w > 0.0) {
      // The fall comes down on the side that faces the field
      float toField = atan(-middle.y, -middle.x);
      float off = atan(sin(a - toField), cos(a - toField)) / DEG;
      float edge = kind.w * (0.62 + 0.5 * noise(vec3(q.z * 0.11, seed, 9.0)) + 0.5 * pow(1.0 - up, 2.0));
      fall = 1.0 - smoothstep(edge * 0.72, edge, abs(off - 6.0 * sin(q.z * 0.05 + seed)));
      d -= fall * (1.5 + 0.5 * noise(vec3(off * 1.3, q.z * 0.09, seed)));
    }
  } else {
    // A slice: two flat cuts and a round back
    float turned = kind.y * DEG;
    vec2 u = vec2(cos(turned) * q.x + sin(turned) * q.y, -sin(turned) * q.x + cos(turned) * q.y);
    u.x += at.z * 0.95;
    const float HALF = 0.36;
    vec3 w = vec3(u, q.z - 0.10 * u.x + 0.06 * at.z);
    float cuts = max(dot(w.xy, vec2(-sin(HALF), cos(HALF))), dot(w.xy, vec2(-sin(HALF), -cos(HALF))));
    d = smax(smax(cuts, length(w.xy) - at.z * 1.95, 0.9), w.z - tall * 0.86, 0.9);
    
  }
  float deep = 0.0;
  if (close > 0.5 && d < 3.0) {
    float hole = min(holes(p + seed, kind.z), holes(p * 1.03 + seed * 2.0 + 31.0, kind.z * 0.42)) + fall * 3.0;
    deep = 1.0 - smoothstep(-0.13 * kind.z, 0.02 * kind.z, hole);
    d = smax(d, -hole, 0.45);
    d -= 0.16 * (fbm(p * 0.55, 3) - 0.5) * (1.0 - fall);
  } else if (close < 0.5 && d < 3.0) d = smax(d, -holes(p + seed, kind.z) - fall * 3.0, 0.45);
  return vec3(d, deep, fall);
}

/** x: distance. y: how deep in a hole. z: molten. */
vec3 map(vec3 p, float close) {
  vec3 hit = vec3((p.z - ground(p.xy)) * 0.72, 0.0, 0.0);
  for (int i = 0; i < HILLS; i++) {
    vec3 h = hill(p, i, close);
    float melt = smin(hit.x, h.x, 3.2);
    if (h.x < hit.x) hit = vec3(melt, h.yz);
    else hit.x = melt;
  }
  return hit;
}

vec3 haze(vec3 ray) {
  float toPlanet = max(dot(normalize(ray.xy), normalize(vec2(0.46, 1.0))), 0.0);
  float toSun = max(dot(normalize(ray.xy), normalize(SUN.xy)), 0.0);
  return vec3(0.17, 0.050, 0.17) + vec3(0.16, 0.055, 0.14) * pow(toPlanet, 12.0) + vec3(0.22, 0.085, 0.07) * pow(toSun, 5.0);
}

void main() {
  vec2 p = place();
  float a = p.x * 2.0 * PI;
  vec3 ray = normalize(vec3(cos(a), sin(a), mix(LOW, HIGH, p.y)));
  vec3 eye = vec3(0.0, 0.0, EYE);
  float t = FROM / length(ray.xy), last = TO;
  vec3 hit = vec3(1.0);
  for (int i = 0; i < 340; i++) {
    hit = map(eye + ray * t, 1.0);
    if (hit.x < 0.0011 * t * 0.35 || t > last) break;
    t += hit.x * 0.46;
  }
  if (t > last) { result = vec4(0.0); return; }

  vec3 q = eye + ray * t, v = -ray;
  vec2 k = vec2(1.0, -1.0);
  float e = 0.0009 * t;
  vec3 n = normalize(k.xyy * map(q + k.xyy * e, 1.0).x + k.yyx * map(q + k.yyx * e, 1.0).x + k.yxy * map(q + k.yxy * e, 1.0).x + k.xxx * map(q + k.xxx * e, 1.0).x);

  float light = 1.0, s = 0.5;
  for (int i = 0; i < 70; i++) {
    float d = map(q + n * 0.25 + SUN * s, 0.0).x;
    light = min(light, 11.0 * d / s);
    s += clamp(d, 0.35, 9.0);
    if (light < 0.005 || s > 130.0) break;
  }
  light = clamp(light, 0.0, 1.0);
  light = light * light * (3.0 - 2.0 * light);
  float open = 0.0, reach = 0.6, weight = 0.5;
  for (int i = 0; i < 5; i++) { open += clamp(map(q + n * reach, 0.0).x / reach, 0.0, 1.0) * weight; reach *= 2.0; weight *= 0.62; }
  open = clamp(open / 1.19, 0.0, 1.0);

  // Cheese: pale and dusty on top, deep orange inside the holes, with layers in the cliffs
  float patch_ = fbm(q * 0.11, 4), layer = noise(vec3(q.z * 0.9 + 2.0 * noise(q * 0.05), 1.0, 1.0));
  vec3 base = mix(vec3(0.98, 0.50, 0.050), vec3(1.0, 0.70, 0.16), smoothstep(0.3, 0.7, patch_ * 0.75 + layer * 0.25));
  base = mix(base, vec3(1.0, 0.80, 0.36), smoothstep(0.55, 0.95, n.z) * 0.6);
  base = mix(base, vec3(0.90, 0.33, 0.012), hit.y * 0.85);
  float facing = dot(n, SUN);
  vec3 sky = mix(vec3(0.21, 0.10, 0.075), vec3(0.23, 0.17, 0.33), 0.5 + 0.5 * n.z);
  vec3 color = base * SUNLIGHT * max(facing, 0.0) * light / PI * 1.15;
  // Light goes into cheese and comes out again, redder
  color += vec3(1.0, 0.40, 0.03) * SUNLIGHT * max((facing + 0.5) / 1.5, 0.0) * mix(light, 1.0, 0.3) * 0.12 * open;
  color += base * sky * open * 1.25;
  color += SUNLIGHT * shine(n, v, SUN, 0.36, 0.045) * light;
  color += vec3(0.42, 0.28, 0.66) * pow(1.0 - max(dot(n, v), 0.0), 4.0) * 0.16 * open;

  if (hit.z > 0.0) {
    // Molten, and running down: hot in the middle of each stream, with a skin where it cools
    float side = atan(q.y, q.x) * 260.0;
    float flow = fbm(vec3(side * 0.55, q.z * 0.075, 3.0), 5);
    float hot = smoothstep(0.30, 0.68, flow) * hit.z;
    vec3 melt = mix(vec3(1.35, 0.36, 0.02), vec3(4.0, 2.35, 0.55), hot * hot);
    color = mix(color, melt + SUNLIGHT * shine(n, v, SUN, 0.18, 0.05) * light, smoothstep(0.0, 0.55, hit.z));
  }
  // What the falls light up around them
  for (int i = 0; i < HILLS; i++) if (WHAT[i].w > 0.0) {
    vec4 at = WHERE[i];
    vec2 from = (at.y - at.z * 0.98) * vec2(cos(at.x * DEG), sin(at.x * DEG));
    vec3 to = vec3(from, clamp(q.z, -20.0, at.w - 14.0)) - q;
    float d2 = dot(to, to);
    color += base * vec3(1.0, 0.42, 0.05) * 62.0 / (d2 + 60.0) * (0.35 + 0.65 * max(dot(n, normalize(to)), 0.0)) * open * (1.0 - hit.z);
  }

  color = mix(color, haze(ray), (1.0 - exp(-max(t - 24.0, 0.0) / 190.0)) * 0.62);
  result = vec4(color, 1.0);
}
