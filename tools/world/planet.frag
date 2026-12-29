// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

// A chopped cheese the size of a planet, with a ring of lettuce and one of red onion. Its radius is 1.
#include "common.glsl"

/** What the picture shows, from its middle (planet radii). */
const vec2 REACH = vec2(2.36, 1.3275);
/** So far away it looks the size it has in the sky (Sky.ts). */
const float FAR = 6.0;
const vec3 AXIS = normalize(vec3(0.30, 0.92, 0.235));
/** The fillings sit a little above the middle, clear of the ring. */
const float LIFT = 0.11;
const vec3 SUN = normalize(vec3(-0.70, 0.52, 0.50));
const vec3 SUNLIGHT = vec3(3.3, 3.0, 2.62);
const float RING_IN = 1.36, RING_OUT = 2.18;

const float BUN = 1.0, SEED = 2.0, CHEESE = 3.0, MEAT = 4.0, LETTUCE = 5.0, TOMATO = 6.0, HEEL = 7.0;

/** How far down the cheese has run at this longitude. */
float cheeseEdge(float lon) {
  const float DRIPS = 17.0;
  float at = (lon / (2.0 * PI) + 0.36) * DRIPS;
  float sum = exp(-40.0 * 0.085);
  for (float i = -1.0; i <= 1.0; i++) {
    float cell = floor(at) + i, id = mod(cell, DRIPS);
    float middle = cell + 0.5 + (hash1(id + 3.1) - 0.5) * 0.5;
    float wide = mix(0.36, 0.60, hash1(id + 9.7));
    float down = mix(0.04, 0.40, pow(hash1(id + 5.3), 1.35));
    float x = (at - middle) / wide;
    if (abs(x) < 1.0) sum += exp(-40.0 * (0.085 - down * pow(1.0 - x * x, 0.75))) - exp(-40.0 * 0.085);
  }
  return -log(sum) / 40.0;
}

float seeds(vec3 q) {
  vec3 n = normalize(q);
  vec2 flat_ = n.xz * sqrt(2.0 / (1.0 + n.y)) * 8.6;
  float d = 1.0;
  for (float j = -1.0; j <= 1.0; j++) for (float i = -1.0; i <= 1.0; i++) {
    vec2 cell = floor(flat_) + vec2(i, j);
    if (hash1(cell + 17.0) > 0.74) continue;
    vec2 at = (cell + 0.5 + (hash2(cell) - 0.5) * 0.72) / 8.6;
    float r2 = dot(at, at);
    if (r2 > 1.12) continue; // None near the lip
    vec3 up = vec3(at.x * sqrt(1.0 - r2 * 0.25), 1.0 - r2 * 0.5, at.y * sqrt(1.0 - r2 * 0.25));
    float spin = hash1(cell + 5.0) * 6.2832;
    vec3 side = normalize(cross(up, vec3(cos(spin), 0.3, sin(spin))));
    vec3 along = cross(side, up);
    vec3 p = q - up * 1.052;
    vec3 local = vec3(dot(p, along), dot(p, up), dot(p, side));
    // A drop: pointed at one end
    vec3 half_ = vec3(0.037, 0.0145, 0.021 * (1.0 - 9.0 * local.x));
    half_.z = clamp(half_.z, 0.006, 0.024);
    float k = length(local / half_), m = length(local / (half_ * half_));
    d = min(d, k * (k - 1.0) / m);
  }
  return d;
}

vec2 nearer(vec2 a, vec2 b) { return a.x < b.x ? a : b; }

vec2 map(vec3 q) {
  float r = length(q), lon = atan(q.z, q.x), rho = length(q.xz), y = q.y - LIFT;

  // Top bun: a dome with a lip that rounds under
  float bun = length(q * vec3(1.0, 1.035, 1.0)) - 1.05 - 0.016 * (noise(q * 2.6 + 4.0) - 0.5);
  bun = smax(bun, 0.165 + 0.012 * sin(lon * 3.0 + 1.0) - y, 0.2);
  if (bun < 0.05) bun -= 0.007 * (fbm(q * 9.0, 4) - 0.5) + 0.0035 * (fbm(q * 34.0, 3) - 0.5);
  vec2 hit = vec2(bun, BUN);
  if (abs(bun) < 0.05 && q.y > 0.3) hit = nearer(hit, vec2(seeds(q), SEED));

  // Melted cheese: a sheet over the meat that runs down in drips, each with a bead at its end
  float low = cheeseEdge(lon);
  float bead = 0.024 * exp(-pow((y - low - 0.03) / 0.035, 2.0));
  float cheese = abs(r - 1.018 - 0.4 * bead) - 0.022 - bead;
  cheese = smax(cheese, (low - y) * 0.7, 0.05);
  cheese = smax(cheese, y - 0.2, 0.05);
  hit = nearer(hit, vec2(cheese * 0.7, CHEESE));

  // Chopped meat, with bits of onion in it
  float meat = smax(r - 0.965, abs(y + 0.075) - 0.135, 0.1);
  if (meat < 0.16) {
    vec3 c = cells(q * 7.0 + 0.6 * vec3(noise(q * 4.0), noise(q * 4.0 + 9.0), noise(q * 4.0 + 19.0)));
    vec3 s = cells(q * 17.0 + 3.0);
    meat -= 0.095 * (1.0 - smoothstep(0.0, 0.8, c.x)) - 0.03 + 0.022 * (1.0 - smoothstep(0.0, 0.7, s.x));
    meat = meat * 0.62 - 0.004 * noise(q * 60.0);
  }
  hit = nearer(hit, vec2(meat, MEAT));

  // Lettuce: a thin leaf with a frilled edge
  float wild = smoothstep(0.72, 1.06, rho);
  float frill = sin(lon * 21.0 + 3.0 * sin(lon * 4.0)) + 0.5 * sin(lon * 47.0 + 2.0 * sin(lon * 7.0));
  float leafY = -0.225 + wild * (0.042 * frill - 0.02 + 0.03 * sin(lon * 5.0));
  float leaf = abs(y - leafY) * 0.42 - 0.0065;
  leaf = smax(leaf, rho - 1.085 - 0.03 * sin(lon * 9.0 + 2.0) - 0.012 * sin(lon * 63.0), 0.012);
  hit = nearer(hit, vec2(leaf, LETTUCE));

  // Tomato, in slices that overlap
  const float SLICES = 7.0;
  float turn_ = lon / (2.0 * PI) * SLICES;
  for (float i = 0.0; i <= 1.0; i++) {
    float slice = floor(turn_) + i, id = mod(slice, SLICES);
    float a = (slice + 0.1 * hash1(id)) / SLICES * 2.0 * PI;
    vec3 p = q - vec3(cos(a) * 0.55, LIFT - 0.292 + 0.01 * (mod(id, 2.0) - 0.5), sin(a) * 0.55);
    p.y -= 0.03 * (hash1(id + 4.0) - 0.5) * (dot(p.xz, vec2(cos(a), sin(a))));
    float disc = length(p.xz) - 0.475 - 0.02 * hash1(id + 2.0);
    hit = nearer(hit, vec2(smax(disc, abs(p.y) - 0.027, 0.03), TOMATO));
  }

  // The heel
  float heel = smax(length(q * vec3(1.0, 1.02, 1.0)) - 0.995 - 0.012 * (noise(q * 3.0 + 40.0) - 0.5), y + 0.335, 0.12);
  if (heel < 0.05) heel -= 0.006 * (fbm(q * 11.0 + 7.0, 4) - 0.5) + 0.003 * (fbm(q * 40.0, 3) - 0.5);
  return nearer(hit, vec2(heel, HEEL));
}

vec3 normalAt(vec3 q, float e) {
  vec2 k = vec2(1.0, -1.0);
  return normalize(k.xyy * map(q + k.xyy * e).x + k.yyx * map(q + k.yyx * e).x + k.yxy * map(q + k.yxy * e).x + k.xxx * map(q + k.xxx * e).x);
}

/** How dense the rings are this far out, and their color. */
vec4 ringAt(vec3 h) {
  float rho = length(h.xz), lon = atan(h.z, h.x);
  float inside = smoothstep(RING_IN, RING_IN + 0.03, rho) * (1.0 - smoothstep(RING_OUT - 0.05, RING_OUT, rho));
  if (inside <= 0.0) return vec4(0.0);
  float bands = 0.55 + 0.45 * noise(vec3(rho * 26.0, 1.0, 1.0));
  bands *= 0.62 + 0.38 * noise(vec3(rho * 74.0, 5.0, 1.0));
  bands *= 0.75 + 0.25 * noise(vec3(rho * 230.0, 9.0, 1.0));
  float gap = smoothstep(0.012, 0.03, abs(rho - 1.79)) * smoothstep(0.004, 0.012, abs(rho - 1.985)) * smoothstep(0.003, 0.01, abs(rho - 1.53));
  // It is made of pieces: they show as grain, stretched the way they go around
  float grain = noise(vec3(rho * 120.0, lon * 70.0, 3.0)) * 0.6 + noise(vec3(rho * 260.0, lon * 190.0, 7.0)) * 0.4;
  float glint = pow(noise(vec3(rho * 330.0, lon * 420.0, 11.0)), 14.0) * 9.0;
  float dense = inside * gap * bands * (0.72 + 0.5 * grain);
  float outer = smoothstep(1.76, 1.82, rho);
  vec3 leaf = mix(vec3(0.045, 0.20, 0.03), vec3(0.24, 0.55, 0.10), noise(vec3(rho * 38.0, 2.0, 2.0)));
  vec3 onion = mix(vec3(0.13, 0.035, 0.27), vec3(0.46, 0.20, 0.72), noise(vec3(rho * 44.0, 4.0, 2.0)));
  vec3 color = mix(leaf, onion, outer) * (0.7 + 0.6 * grain) + glint * vec3(0.8, 0.85, 0.7);
  return vec4(color * 0.8, clamp(dense * 1.1, 0.0, 0.88));
}

/** How much sun gets past the planet and the rings to here. */
float sunAt(vec3 q, vec3 sun) {
  float t = 0.02, open = 1.0;
  for (int i = 0; i < 40; i++) {
    float d = map(q + sun * t).x;
    open = min(open, 14.0 * d / t);
    t += clamp(d, 0.012, 0.1);
    if (open < 0.005 || t > 1.4) break;
  }
  open = clamp(open, 0.0, 1.0);
  float ring = -q.y / sun.y;
  if (ring > 0.0) open *= 1.0 - 0.72 * ringAt(q + sun * ring).a;
  return open * open * (3.0 - 2.0 * open);
}

void main() {
  vec2 p = (place() * 2.0 - 1.0) * REACH;
  vec3 e1 = normalize(cross(vec3(0.0, 0.0, 1.0), AXIS));
  mat3 toPlanet = transpose(mat3(e1, AXIS, cross(e1, AXIS)));
  vec3 eye = toPlanet * vec3(0.0, 0.0, FAR);
  vec3 ray = toPlanet * normalize(vec3(p, -FAR));
  vec3 sun = toPlanet * SUN;

  // Find the planet
  vec3 color = vec3(0.0);
  float solid = 0.0, depth = 1e9;
  float b = dot(eye, ray), c = dot(eye, eye) - 1.21 * 1.21, disc = b * b - c;
  if (disc > 0.0) {
    float t = -b - sqrt(disc), last = -b + sqrt(disc);
    vec2 hit = vec2(1.0);
    for (int i = 0; i < 190; i++) {
      hit = map(eye + ray * t);
      if (hit.x < 0.0006 || t > last) break;
      t += hit.x * 0.75;
    }
    if (t < last) {
      vec3 q = eye + ray * t, v = -ray;
      vec3 n = normalAt(q, 0.0014);
      vec3 globe = normalize(q);
      float id = hit.y, lat = q.y, lon = atan(q.z, q.x);
      float open = 1.0;
      for (float i = 1.0; i <= 5.0; i++) open -= max(0.0, 0.022 * i - map(q + n * 0.022 * i).x) * (0.9 / i) / 0.05;
      open = clamp(open, 0.08, 1.0);

      vec3 base = vec3(0.8), inner = vec3(0.0); // inner: what light turns into on its way through
      float rough = 0.6, soft = 0.0;
      if (id == BUN || id == HEEL) {
        float toast = id == BUN ? smoothstep(0.30, 0.86, lat + 0.22 * (fbm(q * 3.1, 4) - 0.5)) : 0.45 * smoothstep(0.2, 0.9, -lat);
        base = mix(vec3(0.88, 0.60, 0.29), vec3(0.76, 0.375, 0.115), smoothstep(0.0, 0.45, toast));
        base = mix(base, vec3(0.42, 0.145, 0.035), smoothstep(0.35, 1.0, toast) * 0.85);
        base *= 0.80 + 0.42 * fbm(q * 13.0 + 3.0, 4);
        base = mix(base, vec3(0.30, 0.10, 0.025), smoothstep(0.63, 0.82, fbm(q * 6.0 + 21.0, 5)) * 0.55);
        base = mix(base, vec3(0.93, 0.74, 0.47), (1.0 - smoothstep(0.16, 0.30, lat)) * step(id, 1.5) * 0.7);
        rough = id == BUN ? 0.40 : 0.62;
        inner = vec3(0.35, 0.13, 0.03);
        soft = 0.35;
      } else if (id == SEED) {
        base = mix(vec3(0.93, 0.80, 0.55), vec3(0.80, 0.56, 0.27), noise(q * 21.0));
        rough = 0.42;
        inner = vec3(0.4, 0.25, 0.1);
        soft = 0.4;
      } else if (id == CHEESE) {
        base = mix(vec3(1.0, 0.50, 0.045), vec3(1.0, 0.64, 0.10), fbm(q * 5.0, 3));
        rough = 0.20;
        inner = vec3(1.0, 0.30, 0.01);
        soft = 1.0;
      } else if (id == MEAT) {
        vec3 k = cells(q * 7.0 + 0.6 * vec3(noise(q * 4.0), noise(q * 4.0 + 9.0), noise(q * 4.0 + 19.0)));
        base = mix(vec3(0.15, 0.052, 0.024), vec3(0.40, 0.185, 0.095), fbm(q * 15.0, 4));
        base = mix(base, vec3(0.05, 0.018, 0.01), smoothstep(0.5, 0.75, fbm(q * 9.0 + 5.0, 4)) * 0.7);
        rough = 0.32;
        inner = vec3(0.25, 0.05, 0.02);
        soft = 0.2;
        if (k.z > 0.84) { base = mix(vec3(0.86, 0.80, 0.62), vec3(0.9, 0.72, 0.5), noise(q * 30.0)); inner = vec3(0.6, 0.45, 0.25); soft = 0.7; }
        else if (k.z > 0.77) { base = vec3(0.16, 0.42, 0.07); inner = vec3(0.2, 0.5, 0.05); soft = 0.5; }
      } else if (id == LETTUCE) {
        float rho = length(q.xz);
        base = mix(vec3(0.55, 0.78, 0.26), vec3(0.13, 0.42, 0.045), smoothstep(0.86, 1.05, rho + 0.05 * noise(q * 14.0)));
        base *= 0.75 + 0.5 * noise(vec3(lon * 60.0, rho * 9.0, 1.0));
        rough = 0.38;
        inner = vec3(0.35, 0.75, 0.08);
        soft = 1.0;
      } else {
        base = mix(vec3(0.80, 0.055, 0.022), vec3(0.95, 0.20, 0.07), noise(q * 11.0));
        rough = 0.18;
        inner = vec3(0.9, 0.08, 0.02);
        soft = 0.7;
      }

      float facing = dot(n, sun), light = sunAt(q + n * (id == SEED ? 0.022 : 0.006), sun);
      float day = smoothstep(-0.12, 0.42, dot(globe, sun));
      float direct = max(facing, 0.0) * light;
      // Light that goes in and comes out again, past where the shadow starts
      float through = max(0.0, (facing + 0.55) / 1.55) * mix(light, 1.0, 0.35) * day;
      vec3 sky = mix(vec3(0.035, 0.022, 0.075), vec3(0.17, 0.13, 0.30), 0.5 + 0.5 * n.y);
      color = base * SUNLIGHT * direct / PI;
      color += inner * SUNLIGHT * through * soft * 0.13;
      color += base * sky * open * (0.35 + 0.65 * day);
      color *= mix(open, 1.0, 0.45);
      color += SUNLIGHT * shine(n, v, sun, rough, 0.045) * light;
      // The sky and the ring, mirrored in what is wet or glazed
      float edge = pow(1.0 - max(dot(n, v), 0.0), 5.0);
      color += (0.03 + 0.5 * edge) * (1.0 - rough) * mix(vec3(0.05, 0.03, 0.10), vec3(0.42, 0.34, 0.66), smoothstep(-0.2, 0.9, reflect(ray, n).y)) * open * (0.3 + 0.7 * day);
      // Someone lives there: lights on the night side
      if (id == BUN || id == HEEL) {
        vec3 town = cells(globe * 34.0);
        float crowd = smoothstep(0.48, 0.70, fbm(globe * 4.0 + 11.0, 4));
        color += vec3(1.0, 0.55, 0.18) * 1.5 * (1.0 - smoothstep(0.05, 0.20, town.x)) * step(0.45, town.z) * crowd * (1.0 - smoothstep(-0.28, -0.04, dot(globe, sun)));
      }
      // Its air, thickest along the edge
      float limb = pow(1.0 - max(dot(globe, v), 0.0), 3.6);
      color = mix(color, vec3(0.46, 0.30, 0.86) * (0.05 + 1.05 * day), limb * 0.2);
      solid = 1.0;
      depth = t;
    }
  }

  // The rings, in front of it or behind it
  float t = -eye.y / ray.y;
  if (t > 0.0) {
    vec3 h = eye + ray * t;
    vec4 ring = ringAt(h);
    if (ring.a > 0.0) {
      // The planet's shadow, with a soft edge
      float along = dot(h, sun);
      float past = along < 0.0 ? smoothstep(0.93, 1.07, length(h - sun * along)) : 1.0;
      // Seen against the light it glows
      float ahead = pow(max(dot(ray, sun), 0.0), 3.0);
      vec3 lit = ring.rgb * (SUNLIGHT * (0.30 + 0.5 * ahead) * past + vec3(0.03, 0.02, 0.06));
      if (t < depth) { color = mix(color, lit, ring.a); solid = solid + ring.a * (1.0 - solid); if (solid < 1.0) color = lit * ring.a; }
      else if (solid == 0.0) { color = lit * ring.a; solid = ring.a; }
    }
  }
  result = vec4(color, solid);
}
