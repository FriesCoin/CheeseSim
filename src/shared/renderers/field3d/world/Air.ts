// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * What moves in the air: steam over the molten cheese and the store's grill, dust in the light over the field, and now and then a shooting star.
 */

import * as THREE from "three";
import { FAR, POOLS, RIVER, VENT, makeRandom } from "./layout";

export default class Air {
  readonly group = new THREE.Group();
  private pixels = { value: 1 };
  private much = { value: 1 };

  /** How much of it there is: 0 = clear, 1 = all. */
  set strength(much: number) {
    this.much.value = much;
    this.group.visible = much > 0.01;
  }

  constructor(uniforms: Record<string, THREE.IUniform>, dust: number, steam: number) {
    const shared = { ...uniforms, pixels: this.pixels, much: this.much };
    this.group.add(this.dust(shared, dust), this.steam(shared, steam), this.meteor(shared));
  }

  /** @param pixels How large something 1 m wide looks from 1 m away (dots). */
  update(pixels: number) {
    this.pixels.value = pixels;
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
        uniform float much;
        varying float vShow;
        void main() {
          // Each drifts around in a box as large as the field, and comes back in on the other side
          vec3 p = fract(position + vec3(time * 0.004, time * 0.0025, -time * 0.0032) * (0.5 + fract(position.x * 91.7)));
          p = (p - vec3(0.5, 0.5, 0.0)) * vec3(8.5, 7.0, 2.7) + 0.09 * sin(time * 0.35 + position.zxy * 40.0);
          vec4 seen = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * seen;
          float far_ = -seen.z;
          gl_PointSize = clamp(0.0042 * pixels / far_, 1.0, 9.0);
          vShow = much * (0.35 + 0.65 * pow(0.5 + 0.5 * sin(time * 0.9 + position.y * 80.0), 3.0)) * smoothstep(0.35, 1.0, far_)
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
      // Over the pools, along the first bends of the river, and out of the store's vent (whole numbers = how high up, in 0.1 m)
      if (i % 8 === 5) corners.push(VENT[0], VENT[1], Math.round(VENT[2] * 10) + 0.05 + 0.9 * random());
      else if (i % 4 !== 3) {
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
        uniform float much;
        uniform sampler2D farFacing;
        varying float vAge;
        varying float vShow;
        varying float vOwn;
        void main() {
          vOwn = fract(position.z);
          vAge = fract(time * (0.045 + 0.02 * vOwn) + vOwn * 7.0);
          float vent = floor(position.z) * 0.1, small = vent > 0.0 ? 0.45 : 1.0;
          float ground = vent > 0.0 ? vent : textureLod(farFacing, position.xy / ${(2 * FAR).toFixed(
            1
          )} + 0.5, 0.0).r + 0.15;
          vec3 p = vec3(position.xy, ground + 2.3 * small * vAge);
          p.xy += (vec2(0.55, 0.30) * vAge * vAge * 1.8 + 0.22 * sin(time * 0.4 + vOwn * 30.0 + vec2(0.0, 1.7))) * small;
          vec4 seen = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * seen;
          vShow = much * smoothstep(0.0, 0.2, vAge) * (1.0 - smoothstep(0.45, 1.0, vAge)) * smoothstep(2.0, 5.0, -seen.z);
          // (What can't be seen isn't drawn: it is large, and see-through things are all worked out, one behind the other)
          gl_PointSize = vShow < 0.04 ? 0.0 : min((0.8 + 2.4 * vAge) * small * pixels / -seen.z, 420.0);
          if (vShow < 0.04) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      `
        const float steamStrength = ${(0.085 * Math.sqrt(56 / Math.max(1, amount))).toFixed(
          3
        )}; // Fewer puffs, thicker ones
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
          float show = vShow * wisp * (1.0 - smoothstep(0.15, 1.0, r)) * steamStrength;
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
        forceSinglePass: true,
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
