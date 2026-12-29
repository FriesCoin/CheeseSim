// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Lumps of cheese: boulders and crumbs lying around on the moon, and big pieces drifting by in the sky. */

import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CHEESE_GLSL, MOST_STONES } from "./Ground";
import { HEAVEN_GLSL } from "./heaven";
import { FAR, FLAT, LEVEL, NEAR, SHOP, makeRandom, toPool } from "./layout";

type Random = () => number;

const direction = (random: Random) => {
  const z = random() * 2 - 1;
  const a = random() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), z);
};

/** A lump about 2 across: broken off flat in places, with round holes. */
function makeLump(random: Random, detail: number, holes = 11): THREE.BufferGeometry {
  const ball = new THREE.IcosahedronGeometry(1, detail);
  ball.deleteAttribute("uv");
  ball.deleteAttribute("normal");
  const geometry = mergeVertices(ball, 1e-4);
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  const cuts = Array.from({ length: 7 }, () => ({ way: direction(random), at: 0.52 + 0.34 * random() }));
  const waves = Array.from({ length: 4 }, () => ({
    way: direction(random).multiplyScalar(2 + 3 * random()),
    at: random() * 6
  }));
  const points: THREE.Vector3[] = [];
  for (let i = 0; i < position.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(position, i);
    p.set(
      Math.sign(p.x) * Math.abs(p.x) ** 0.8,
      Math.sign(p.y) * Math.abs(p.y) ** 0.8,
      Math.sign(p.z) * Math.abs(p.z) ** 0.8
    );
    for (const { way, at } of cuts) {
      const over = p.dot(way) - at;
      if (over > 0) p.addScaledVector(way, -over * 0.93);
    }
    p.multiplyScalar(1 + waves.reduce((sum, { way, at }) => sum + 0.018 * Math.sin(p.dot(way) + at), 0));
    points.push(p);
  }
  const deep = new Float32Array(points.length);
  for (let k = 0; k < holes; k++) {
    // Each hole is a ball with its middle just outside: what is inside it moves out to its surface
    const way = direction(random);
    const top = points.reduce((best, p) => (p.dot(way) / p.length() > best.dot(way) / best.length() ? p : best));
    const radius = 0.13 + 0.3 * random() ** 1.6;
    const middle = top.clone().addScaledVector(way, radius * 0.3);
    points.forEach((p, i) => {
      const off = p.clone().sub(middle);
      const from = off.length();
      if (from >= radius) return;
      deep[i] = Math.max(deep[i], Math.min(1, (1 - from / radius) * 2.2));
      p.copy(middle).addScaledVector(off.normalize(), radius);
    });
  }
  points.forEach((p, i) => position.setXYZ(i, p.x, p.y, p.z));
  geometry.setAttribute("deep", new THREE.BufferAttribute(deep, 1));
  geometry.computeVertexNormals();
  return geometry;
}

type Placed = { x: number; y: number; z: number; size: THREE.Vector3; turn: THREE.Euler; kind: number };

/** Boulders put where they make the view better, by hand: x, y, size. */
const BOULDERS: [number, number, number][] = [
  [-11.6, 12.4, 1.55],
  [-13.3, 10.9, 0.85],
  [-9.9, 13.6, 0.6],
  [3.4, 11.6, 0.75],
  [2.3, 12.4, 0.42],
  [12.4, 12.6, 1.25],
  [11.6, 10.2, 0.5],
  [-9.4, -4.4, 0.95],
  [-10.4, -5.6, 0.5],
  [-15.2, 3.6, 1.35],
  [-14.0, 4.9, 0.6],
  [15.6, -1.6, 1.3],
  [14.4, -2.9, 0.55],
  [9.6, 6.0, 0.62],
  [10.2, -5.6, 0.95],
  [11.3, -6.4, 0.45],
  [2.6, -9.4, 0.8],
  [3.7, -10.2, 0.42],
  [-7.2, -9.6, 1.05],
  [-6.0, -10.6, 0.5],
  [18.2, 16.4, 1.9],
  [-20.5, -6.5, 1.8],
  [-2.6, 27.5, 1.7],
  [8.8, 24.5, 1.6],
  [22.5, 5.5, 1.75],
  [7.5, -17.5, 1.7],
  [-14.5, -16.0, 1.9],
  [-22.0, 18.5, 2.2],
  [16.5, -13.5, 1.5],
  [6.7, 6.9, 0.32],
  [-6.6, -5.9, 0.36],
  [6.4, -7.4, 0.4]
];

const FRAGMENT = `
  uniform sampler2D detail;
  varying vec3 vPlace;
  varying vec3 vEye;
  varying vec3 vNormal_;
  varying vec3 vOwn;
  varying vec3 vOwnNormal;
  varying float vDeep;
  varying vec3 vLit;
  ${HEAVEN_GLSL}
  ${CHEESE_GLSL}
  void main() {
    vec3 way = vPlace - vEye;
    float dist = length(way);
    vec3 v = -way / dist, n = normalize(vNormal_);
    #ifdef SHADED
      vec4 d = texture2D(detail, vOwn.xy * 0.55 + vOwn.z * 0.3); // Too small to see from which side it is laid on
    #else
      vec3 o = abs(normalize(vOwnNormal));
      o *= o;
      o *= o;
      o /= o.x + o.y + o.z;
      vec4 d = texture2D(detail, vOwn.yz * 0.55) * o.x + texture2D(detail, vOwn.xz * 0.55 + 0.3) * o.y + texture2D(detail, vOwn.xy * 0.55 + 0.6) * o.z;
    #endif
    n = normalize(n + vec3(d.xy * 2.0 - 1.0, 0.0) * 0.55 * (1.0 - smoothstep(10.0, 40.0, dist)));
    vec3 base = mix(vec3(0.82, 0.46, 0.055), vec3(0.94, 0.69, 0.23), smoothstep(0.25, 0.7, d.b));
    base = mix(base, vec3(0.66, 0.22, 0.012), vDeep * 0.75);
    base = mix(base, base * vec3(0.55, 0.36, 0.20), d.a * 0.8) * (0.72 + 0.42 * d.b);
    vec3 c = cheese(base, n, v, vLit, 0.42) + base * fieldLight(vPlace.xy) * vLit.y * 0.7;
    c = mix(c, haze(-v), (1.0 - exp(-max(dist - 14.0, 0.0) / 150.0)) * 0.62);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export default class Stones {
  readonly group = new THREE.Group();
  /** What the ground has to know, to cast their shadows: x, y, radius, height. */
  static readonly shadows: THREE.Vector4[] = BOULDERS.slice(0, MOST_STONES).map(
    ([x, y, size]) => new THREE.Vector4(x, y, size * 0.92, size * 0.95)
  );
  private materials: THREE.ShaderMaterial[] = [];

  /** @param uniforms The ground's. */
  constructor(uniforms: Record<string, THREE.IUniform>, crumbs: number, drifting: number) {
    const random = makeRandom(20262027);
    // A triangle smaller than a few dots costs as much as a large one: only as many as one can see from the field
    const big = Array.from({ length: 5 }, () => makeLump(random, 6));
    const small = Array.from({ length: 3 }, () => makeLump(random, 2, 4));
    const own = makeRandom(5);
    const tiny = Array.from({ length: 3 }, () => makeLump(own, 1, 4));
    const grains = Array.from({ length: 3 }, () => makeLump(own, 0, 0));
    const farther = Array.from({ length: 5 }, () => makeLump(own, 4));
    const distant = Array.from({ length: 5 }, () => makeLump(own, 3));
    const turned = () => new THREE.Euler(random() * 0.7 - 0.35, random() * 0.7 - 0.35, random() * 6.283);

    const boulders = BOULDERS.map(([x, y, size], i): Placed => {
      const s = new THREE.Vector3(
        size * (0.9 + 0.3 * random()),
        size * (0.8 + 0.3 * random()),
        size * (0.7 + 0.35 * random())
      );
      return { x, y, z: size * 0.32, size: s, turn: turned(), kind: i % big.length };
    });
    const isNear = ({ x, y }: Placed) => Math.hypot(x, y) < 13;
    this.add(big, boulders, uniforms, "GROUND", false, isNear);
    this.add(farther, boulders, uniforms, "GROUND", false, (boulder) => !isNear(boulder));

    // Crumbs: most of them near a boulder, as if they came off it
    const loose: Placed[] = [];
    while (loose.length < crumbs) {
      const near = random() < 0.62;
      const [bx, by, size] = BOULDERS[Math.floor(random() * BOULDERS.length)];
      const a = random() * Math.PI * 2;
      const r = near ? size * (0.9 + 2.2 * random() ** 2) : 5.5 + 22 * random() ** 1.5;
      const [x, y] = near ? [bx + r * Math.cos(a), by + r * Math.sin(a)] : [r * Math.cos(a), r * Math.sin(a)];
      if (Math.abs(x) < LEVEL[0] - 0.4 && Math.abs(y) < LEVEL[1] - 0.4) continue;
      if (toPool(x, y) < 0.5 || Math.hypot(x - SHOP.x, y - SHOP.y) < 3.7) continue;
      if (FLAT.some(([fx, fy, r]) => Math.hypot(x - fx, y - fy) < r)) continue;
      const s = 0.025 + 0.13 * random() ** 3 * (near ? 1.5 : 1);
      loose.push({
        x,
        y,
        z: s * 0.45,
        size: new THREE.Vector3(s * (0.8 + 0.5 * random()), s * (0.8 + 0.5 * random()), s),
        turn: new THREE.Euler(random() * 6, random() * 6, random() * 6),
        kind: loose.length % small.length
      });
    }
    this.add(small, loose, uniforms, "GROUND", true, ({ size }) => size.z >= 0.08);
    this.add(tiny, loose, uniforms, "GROUND", true, ({ size }) => size.z < 0.08 && size.z >= 0.04);
    this.add(grains, loose, uniforms, "GROUND", true, ({ size }) => size.z < 0.04);

    // Pieces in the sky, most of them the way the planet is
    const sky: Placed[] = [];
    for (let i = 0; i < drifting; i++) {
      const a = (i % 3 === 0 ? random() * 360 : 40 + 95 * random()) * (Math.PI / 180);
      const far = 60 + 110 * random();
      const s = (0.5 + 2.4 * random() ** 2.4) * (far / 90);
      sky.push({
        x: far * Math.cos(a),
        y: far * Math.sin(a),
        z: far * Math.tan((3 + 24 * random() ** 1.4) * (Math.PI / 180)),
        size: new THREE.Vector3(s * (0.8 + 0.6 * random()), s, s * (0.7 + 0.5 * random())),
        turn: new THREE.Euler(random() * 6, random() * 6, random() * 6),
        kind: i % big.length
      });
    }
    this.add(distant, sky, uniforms, "DRIFT", false);
  }

  private add(
    kinds: THREE.BufferGeometry[],
    placed: Placed[],
    uniforms: Record<string, THREE.IUniform>,
    where: "GROUND" | "DRIFT",
    shaded: boolean,
    which: (placed: Placed) => boolean = () => true
  ) {
    const material = new THREE.ShaderMaterial({
      fog: false,
      uniforms,
      defines: { [where]: 1, ...(shaded ? { SHADED: 1 } : {}) },
      vertexShader: `
        uniform float time;
        uniform sampler2D nearFacing;
        uniform sampler2D farFacing;
        uniform sampler2D nearLight;
        uniform sampler2D farLight;
        uniform vec3 viewer;
        attribute float deep;
        varying vec3 vPlace;
        varying vec3 vEye;
        varying vec3 vNormal_;
        varying vec3 vOwn;
        varying vec3 vOwnNormal;
        varying float vDeep;
        varying vec3 vLit;
        void main() {
          vDeep = deep;
          vOwn = position * length(instanceMatrix[0].xyz);
          vOwnNormal = normal;
          vec3 at = mat3(instanceMatrix) * position, n = mat3(instanceMatrix) * normal;
          vec2 root = instanceMatrix[3].xy;
          #ifdef DRIFT
            // Turning slowly, each at its own pace
            float turn = time * (0.03 + 0.05 * fract(root.x * 1.7)) + root.y;
            mat2 m = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
            at.xz = m * at.xz;
            n.xz = m * n.xz;
            at += instanceMatrix[3].xyz + vec3(0.0, 0.0, 1.2 * sin(time * 0.05 + root.x));
            vLit = vec3(1.0, 0.75, 0.0);
          #else
            bool near = max(abs(root.x), abs(root.y)) < ${(NEAR - 1.5).toFixed(1)};
            vec4 light = near ? textureLod(nearLight, root / ${(2 * NEAR).toFixed(
              1
            )} + 0.5, 1.0) : textureLod(farLight, root / ${(2 * FAR).toFixed(1)} + 0.5, 0.0);
            float ground = near ? textureLod(nearFacing, root / ${(2 * NEAR).toFixed(
              1
            )} + 0.5, 0.0).r : textureLod(farFacing, root / ${(2 * FAR).toFixed(1)} + 0.5, 0.0).r;
            at += vec3(root, instanceMatrix[3].z + ground);
            float up = smoothstep(-0.55, 0.5, position.z);
            #ifdef SHADED
              vLit = vec3(light.r, (0.45 + 0.55 * up) * light.g, light.b * 0.6);
            #else
              vLit = vec3(1.0, 0.35 + 0.65 * up, light.b * (0.85 - 0.45 * up));
            #endif
          #endif
          vNormal_ = n;
          vPlace = at;
          vEye = viewer;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: FRAGMENT
    });
    this.materials.push(material);
    const matrix = new THREE.Matrix4();
    kinds.forEach((geometry, kind) => {
      const mine = placed.filter((p) => p.kind === kind && which(p));
      if (mine.length === 0) return;
      const mesh = new THREE.InstancedMesh(geometry, material, mine.length);
      mine.forEach(({ x, y, z, size, turn }, i) =>
        mesh.setMatrixAt(i, matrix.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(turn), size))
      );
      mesh.frustumCulled = false;
      this.group.add(mesh);
    });
  }
}
