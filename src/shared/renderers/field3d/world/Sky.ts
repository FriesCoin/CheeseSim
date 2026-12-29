// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { HEAVEN_GLSL, Heaven } from "./heaven";

const RADIUS = 450;

/** The dome with everything that is far away on it, and stars that twinkle. */
export default class Sky {
  readonly group = new THREE.Group();
  readonly dome: THREE.Mesh;
  private stars: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;

  constructor(heaven: Heaven, stars: number) {
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(RADIUS, 48, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: heaven.uniforms,
        vertexShader: `
          uniform vec3 viewer;
          varying vec3 vWay;
          varying vec3 vEye;
          void main() {
            vEye = viewer;
            vWay = position - vEye;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_Position.z = gl_Position.w * 0.999999; // Behind everything
          }`,
        fragmentShader: `
          varying vec3 vWay;
          varying vec3 vEye;
          ${HEAVEN_GLSL}
          void main() {
            vec3 v = normalize(vWay);
            // The pictures have a dot for every 0.00077 rad
            float blur = max(0.0, log2(length(fwidth(v)) / 0.00125));
            gl_FragColor = vec4(heaven(vEye, v, blur), 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`
      })
    );
    // It costs the most to shade, so it goes last: only where nothing else is in front of it
    this.dome.renderOrder = 1000;
    this.dome.frustumCulled = false;
    this.group.add(this.dome);
    if (stars > 0) this.group.add((this.stars = makeStars(heaven, stars)));
  }

  /** @param pixels How many of the picture's dots make one of the screen's. */
  update(seconds: number, pixels: number) {
    if (this.stars === null) return;
    this.stars.material.uniforms.time.value = seconds;
    this.stars.material.uniforms.pixels.value = pixels;
  }
}

function makeStars(heaven: Heaven, amount: number) {
  let seed = 11997;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const position = new Float32Array(amount * 3);
  const look = new Float32Array(amount * 3);
  for (let i = 0; i < amount; i++) {
    // Even over the dome, down to a little under the level
    const z = -0.1 + 1.1 * random();
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    position.set([r * Math.cos(a) * RADIUS * 0.98, r * Math.sin(a) * RADIUS * 0.98, z * RADIUS * 0.98], i * 3);
    // Few are bright, and most of those are blue or orange
    look.set([0.16 + 3.4 * random() ** 14 + 0.5 * random() ** 4, random(), random()], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("look", new THREE.BufferAttribute(look, 3));
  const points = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      uniforms: { ...heaven.uniforms, time: { value: 0 }, pixels: { value: 1 } },
      vertexShader: `
        uniform float time;
        uniform float pixels;
        uniform vec3 viewer;
        attribute vec3 look;
        varying vec3 vColor;
        varying float vSpikes;
        ${HEAVEN_GLSL}
        void main() {
          // Out in space they are all around, not only over the horizon
          vec3 at = position;
          if (afloat > 0.5) {
            float z = clamp((position.z / length(position) + 0.1) / 1.1, 0.0, 1.0) * 2.0 - 1.0;
            at = vec3(normalize(position.xy) * sqrt(1.0 - z * z), z) * length(position);
          }
          vec3 eye = viewer, v = normalize(at);
          // None in front of the planet, its rings or the hills
          float free_ = 1.0;
          if (dot(v, planetDirection) > 0.8) {
            vec2 p = onPlanet(v) / vec2(2.36, 1.3275) * 0.5 + 0.5;
            if (all(greaterThan(p, vec2(0.0))) && all(lessThan(p, vec2(1.0)))) free_ -= textureLod(planetPicture, p, 2.0).a;
          }
          vec3 hit = eye + v * 130.0 / max(length(v.xy), 0.01);
          float high = ((hit.z - 1.8) / 130.0 + 0.12) / 0.442;
          if (high < 1.0 && afloat < 0.5) free_ *= 1.0 - textureLod(landPicture, vec2(atan(hit.y, hit.x) / AROUND, max(high, 0.0)), 1.0).a;
          float twinkle = 0.78 + 0.22 * sin(time * (1.2 + 3.0 * look.z) + look.z * 60.0) * sin(time * 0.7 + look.y * 40.0);
          vec3 tint = look.y < 0.5 ? mix(vec3(0.55, 0.70, 1.0), vec3(1.0), look.y * 2.0) : mix(vec3(1.0), vec3(1.0, 0.66, 0.38), look.y * 2.0 - 1.0);
          vColor = tint * look.x * twinkle * max(free_, 0.0) * max(afloat, smoothstep(-0.07, 0.09, v.z));
          vSpikes = smoothstep(0.9, 2.2, look.x);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
          gl_Position.z = gl_Position.w * 0.99999;
          gl_PointSize = pixels * (1.6 + 1.1 * min(look.x, 1.2) + 9.0 * vSpikes);
        }`,
      fragmentShader: `
        varying vec3 vColor;
        varying float vSpikes;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r = length(p);
          // (Rays make the point bigger, not the star in it)
          float dot_ = mix(1.0 - smoothstep(0.35, 1.0, r * (1.0 + 3.1 * vSpikes)), exp(-r * r * 60.0) * 2.4, vSpikes);
          // The brightest ones have rays
          vec2 a = abs(p);
          float rays = exp(-min(a.x, a.y) * 34.0) * exp(-max(a.x, a.y) * 5.5) * (1.0 - smoothstep(0.7, 1.0, r));
          gl_FragColor = vec4(vColor * (dot_ + rays * vSpikes * 0.8), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
  );
  points.renderOrder = 1001;
  points.frustumCulled = false;
  return points;
}
