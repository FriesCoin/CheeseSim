// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

// The night sky behind everything: clouds of gas you look through, dust in front of them, and the band of the galaxy. Only the
// clouds: the sky's own color and the bright stars are drawn live (Sky.ts). Across = the direction, up = the angle over the horizon.
#include "common.glsl"

const float DEG = PI / 180.0;
/** The lowest angle in the picture; the top is straight up. */
const float LOW = -14.0 * DEG;

vec3 toward(float around, float up) { return vec3(cos(around * DEG) * cos(up * DEG), sin(around * DEG) * cos(up * DEG), sin(up * DEG)); }

void main() {
  vec2 p = place();
  float a = p.x * 2.0 * PI, up = mix(LOW, PI / 2.0, p.y);
  vec3 v = vec3(cos(a) * cos(up), sin(a) * cos(up), sin(up));
  // The galaxy climbs out from behind the big mesa and leans over the field
  vec3 plane = normalize(cross(toward(142.0, -4.0), toward(84.0, 46.0)));
  vec3 heart = toward(118.0, 20.0);

  vec3 light = vec3(0.0);
  float left = 1.0; // What still gets through
  float s = 1.0 + 0.09 * hash1(vec3(gl_FragCoord.xy, turn));
  for (int i = 0; i < 44; i++) {
    vec3 q = v * s;
    vec3 bend = vec3(fbm(q * 1.3 + 7.0, 4), fbm(q * 1.3 + 17.0, 4), fbm(q * 1.3 + 37.0, 4)) - 0.5;
    vec3 w = q + bend * 1.5;
    float off = dot(q, plane) + 0.35 * bend.x;
    float band = exp(-off * off * 7.5);
    float wisp = fbm(w * 1.9, 6);
    float gas = smoothstep(0.52, 0.84, wisp + 0.15 * band - 0.02);
    float far_ = smoothstep(0.52, 0.8, fbm(w * 0.9 + 50.0, 4));
    // Colors in big patches: violet, magenta, a little sea green, gold near the heart of the galaxy
    float hue = fbm(q * 0.8 + 90.0, 3), glow = max(dot(v, heart), 0.0);
    vec3 color = mix(vec3(0.30, 0.10, 0.80), vec3(0.92, 0.13, 0.52), smoothstep(0.38, 0.60, hue));
    color = mix(color, vec3(0.05, 0.52, 0.48), smoothstep(0.56, 0.72, fbm(q * 0.95 + 130.0, 3)) * 0.8);
    color = mix(color, vec3(1.0, 0.50, 0.15), pow(glow, 9.0) * 0.75);
    float shell = gas * (0.13 + 0.80 * band) + 0.08 * far_ * gas;
    // Ridged edges, where the gas is lit from inside
    float ridge = pow(1.0 - abs(2.0 * fbm(w * 3.7 + 11.0, 5) - 1.0), 5.0);
    light += left * color * shell * (0.22 + 2.9 * ridge) * 0.092;
    light += left * mix(vec3(0.55, 0.42, 0.95), vec3(1.0, 0.72, 0.42), pow(glow, 5.0)) * exp(-off * off * 24.0) * 0.0075 * (0.2 + 1.6 * wisp * wisp);
    // Dark dust
    float dust = smoothstep(0.49, 0.66, fbm(w * 2.3 + 70.0, 6)) * (0.25 + band);
    left *= exp(-(shell * 0.12 + dust * 0.50));
    s += 0.09;
  }
  // Far more stars than anyone could count, most of them in the band
  float off = dot(v, plane);
  float many = exp(-off * off * 16.0);
  vec3 c = cells(v * 300.0), f = cells(v * 640.0);
  float near_ = pow(c.z, 7.0) * exp(-c.x * c.x * 30.0), dim = pow(f.z, 3.0) * exp(-f.x * f.x * 22.0);
  light += (near_ * (0.18 + 0.55 * many) + dim * (0.02 + 0.15 * many)) * left * mix(vec3(0.75, 0.78, 1.0), vec3(1.0, 0.82, 0.6), hash1(c.z * 91.0));
  // It thins out toward the horizon, where the glow of the moon takes over
  light *= smoothstep(-0.20, 0.03, v.z);
  result = vec4(light, 1.0);
}
