// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * What moves in the air: steam over the molten cheese, dust in the light over the field, now and then a shooting star, and
 * pollen when a HIVE tips.
 */

import * as THREE from "three";
import { FAR, POOLS, RIVER, makeRandom } from "./layout";

/** How long pollen dust hangs in the air. */
const POLLEN_SECONDS = 3;

export default class Air {
  readonly group = new THREE.Group();
  private pixels = { value: 1 };
  private burst: THREE.Points;
  private burstFrom = {
    start: { value: -100 },
    from: { value: new THREE.Vector3() },
    toward: { value: new THREE.Vector3() },
    tint: { value: new THREE.Color() }
  };

  constructor(uniforms: Record<string, THREE.IUniform>, dust: number, steam: number) {
    const shared = { ...uniforms, pixels: this.pixels };
    this.burst = this.pollen(shared, dust);
    this.group.add(this.dust(shared, dust), this.steam(shared, steam), this.meteor(shared), this.burst);
  }

  /** @param pixels How large something 1 m wide looks from 1 m away (dots). */
  update(pixels: number, seconds: number) {
    this.pixels.value = pixels;
    this.burst.visible = seconds - this.burstFrom.start.value < POLLEN_SECONDS;
  }

  /** A cloud of golden dust out of a CELL. @param out Which way its mouth faces. */
  puff(from: THREE.Vector3, out: THREE.Vector3, tint: THREE.Color, seconds: number) {
    this.burstFrom.start.value = seconds;
    this.burstFrom.from.value.copy(from);
    this.burstFrom.toward.value.copy(out).normalize();
    this.burstFrom.tint.value.copy(tint);
  }

  private pollen(uniforms: Record<string, THREE.IUniform>, amount: number) {
    const random = makeRandom(810);
    const corners = Array.from({ length: amount }, () => [random(), random(), random()]).flat();
    return this.points(
      corners,
      `
        uniform float time;
        uniform float pixels;
        uniform float start;
        uniform vec3 from;
        uniform vec3 toward;
        varying float vShow;
        varying float vOwn;
        float of(float n) { return fract(sin(n * 91.7 + position.x * 53.1) * 43758.5453); }
        void main() {
          vOwn = of(3.0);
          float t = time - start - 0.12 * of(5.0), life = ${POLLEN_SECONDS.toFixed(1)} * (0.45 + 0.5 * of(7.0));
          vec3 ball = normalize(position - 0.5 + 0.001) * sqrt(of(9.0));
          vec3 across = normalize(cross(toward, vec3(0.0, 0.0, 1.0)));
          // Thrown out of the mouth, slowed by the air, then sinking and swirling
          vec3 speed = toward * (0.5 + 1.5 * of(11.0)) + ball * 1.0 + vec3(0.0, 0.0, 0.55);
          vec3 p = from + across * (position.y - 0.5) * 0.42 + speed * (1.0 - exp(-2.1 * t)) / 2.1;
          p += 0.05 * t * sin(time * 2.3 + position.zxy * 50.0) - vec3(0.0, 0.0, 0.16 * t * t);
          p.z = max(p.z, 0.01);
          vec4 seen = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * seen;
          float size = mix(0.009, 0.032, pow(of(13.0), 4.0)) * pixels / -seen.z;
          gl_PointSize = clamp(size, 1.0, 40.0);
          float twinkle = 0.55 + 0.45 * sin(time * (9.0 + 14.0 * vOwn) + vOwn * 40.0);
          vShow = t > 0.0 && t < life ? twinkle * smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(0.45, 1.0, t / life)) * min(size, 1.0) : 0.0;
        }`,
      `
        uniform vec3 tint;
        varying float vShow;
        varying float vOwn;
        void main() {
          float r = length(gl_PointCoord * 2.0 - 1.0);
          vec3 c = vOwn < 0.72 ? vec3(3.6, 2.1, 0.42) : tint * 1.6;
          gl_FragColor = vec4(c * (exp(-r * r * 5.0) - 0.0067) * vShow, 0.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      { ...uniforms, ...this.burstFrom },
      8
    );
  }

  private points(
    corners: number[],
    vertexShader: string,
    fragmentShader: string,
    uniforms: Record<string, THREE.IUniform>,
    order: number
  ) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
    const points = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        fog: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor
      })
    );
    points.frustumCulled = false;
    points.renderOrder = order;
    return points;
  }

  private dust(uniforms: Record<string, THREE.IUniform>, amount: number) {
    const random = makeRandom(404);
    const corners = Array.from({ length: amount }, () => [random(), random(), random()]).flat();
    return this.points(
      corners,
      `
        uniform float time;
        uniform float pixels;
        varying float vShow;
        void main() {
          // Each drifts around in a box as large as the field, and comes back in on the other side
          vec3 p = fract(position + vec3(time * 0.004, time * 0.0025, -time * 0.0032) * (0.5 + fract(position.x * 91.7)));
          p = (p - vec3(0.5, 0.5, 0.0)) * vec3(8.5, 7.0, 2.7) + 0.09 * sin(time * 0.35 + position.zxy * 40.0);
          vec4 seen = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * seen;
          float far_ = -seen.z;
          gl_PointSize = clamp(0.0042 * pixels / far_, 1.0, 9.0);
          vShow = (0.35 + 0.65 * pow(0.5 + 0.5 * sin(time * 0.9 + position.y * 80.0), 3.0)) * smoothstep(0.35, 1.0, far_)
            * smoothstep(0.0, 0.3, p.z) * (1.0 - smoothstep(2.0, 2.7, p.z)) * min(1.0, 0.0042 * pixels / far_);
        }`,
      `
        varying float vShow;
        void main() {
          float r = length(gl_PointCoord * 2.0 - 1.0);
          gl_FragColor = vec4(vec3(1.0, 0.82, 0.56) * (1.0 - smoothstep(0.2, 1.0, r)) * vShow * 0.42, 0.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      uniforms,
      6
    );
  }

  private steam(uniforms: Record<string, THREE.IUniform>, amount: number) {
    const random = makeRandom(77);
    const corners: number[] = [];
    for (let i = 0; i < amount; i++) {
      // Over the pools, and along the first bends of the river
      if (i % 4 !== 3) {
        const [x, y, r] = POOLS[i % POOLS.length];
        const a = random() * Math.PI * 2;
        const from = r * 0.8 * Math.sqrt(random());
        corners.push(x + from * Math.cos(a), y + from * Math.sin(a), random());
      } else {
        const t = random() * 3.999;
        const [a, b] = [RIVER[Math.floor(t)], RIVER[Math.floor(t) + 1]];
        corners.push(a[0] + (b[0] - a[0]) * (t % 1), a[1] + (b[1] - a[1]) * (t % 1), random());
      }
    }
    return this.points(
      corners,
      `
        uniform float time;
        uniform float pixels;
        uniform sampler2D farFacing;
        varying float vAge;
        varying float vShow;
        varying float vOwn;
        void main() {
          vOwn = position.z;
          vAge = fract(time * (0.045 + 0.02 * vOwn) + vOwn * 7.0);
          float ground = textureLod(farFacing, position.xy / ${(2 * FAR).toFixed(1)} + 0.5, 0.0).r;
          vec3 p = vec3(position.xy, ground + 0.15 + 2.3 * vAge);
          p.xy += vec2(0.55, 0.30) * vAge * vAge * 1.8 + 0.22 * sin(time * 0.4 + vOwn * 30.0 + vec2(0.0, 1.7));
          vec4 seen = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * seen;
          gl_PointSize = min((0.8 + 2.4 * vAge) * pixels / -seen.z, 700.0);
          vShow = smoothstep(0.0, 0.2, vAge) * (1.0 - smoothstep(0.45, 1.0, vAge)) * smoothstep(2.0, 5.0, -seen.z);
        }`,
      `
        uniform sampler2D detail;
        varying float vAge;
        varying float vShow;
        varying float vOwn;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0) discard;
          float a = vOwn * 40.0 + vAge * 0.8;
          vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * p;
          float wisp = smoothstep(0.30, 0.80, textureLod(detail, q * 0.07 + vOwn, 3.0).b * 0.6 + textureLod(detail, q * 0.15 + vOwn * 3.0 + vAge * 0.05, 2.0).b * 0.4);
          float show = vShow * wisp * (1.0 - smoothstep(0.15, 1.0, r)) * 0.085;
          vec3 c = mix(vec3(1.5, 0.66, 0.16), vec3(0.42, 0.24, 0.42), smoothstep(0.0, 0.55, vAge));
          gl_FragColor = vec4(c * show, show * 0.55);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      uniforms,
      5
    );
  }

  /** A ribbon that is out of sight most of the time. */
  private meteor(uniforms: Record<string, THREE.IUniform>) {
    const geometry = new THREE.PlaneGeometry(1, 1);
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: `
          uniform float time;
          varying vec2 vAt;
          varying float vShow;
          float of(float n) { return fract(sin(n * 78.233) * 43758.5453); }
          void main() {
            vAt = uv;
            const float EVERY = 9.0;
            float turn = floor(time / EVERY), t = fract(time / EVERY) * EVERY;
            float long_ = 0.45 + 0.4 * of(turn + 3.0), age = (t - 3.0 * of(turn)) / long_;
            float a = of(turn + 7.0) * 6.2832, up = 0.16 + 0.42 * of(turn + 11.0), side = of(turn + 13.0) < 0.5 ? -1.0 : 1.0;
            // The head runs ahead of the tail
            float s = age * 0.42 - (1.0 - uv.x) * 0.16 * clamp(age * 2.0, 0.0, 1.0);
            float here = a + side * s * 1.1, high = up + 0.10 - s * 0.55;
            vec3 v = vec3(cos(here) * cos(high), sin(here) * cos(high), sin(high));
            vec3 on = normalize(vec3(-sin(here) * side * 1.1, cos(here) * side * 1.1, -0.55));
            vec3 p = (v + cross(v, on) * (uv.y - 0.5) * 0.0045) * 430.0;
            vShow = age > 0.0 && age < 1.0 ? sin(age * 3.14159) : 0.0;
            gl_Position = vShow > 0.0 ? projectionMatrix * modelViewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
          }`,
        fragmentShader: `
          varying vec2 vAt;
          varying float vShow;
          void main() {
            float across = 1.0 - abs(vAt.y * 2.0 - 1.0);
            gl_FragColor = vec4(mix(vec3(0.45, 0.35, 1.0), vec3(1.0, 0.95, 0.85), vAt.x) * pow(vAt.x, 3.0) * across * across * vShow * 5.0, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`
      })
    );
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    return mesh;
  }
}
