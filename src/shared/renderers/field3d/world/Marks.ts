// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Who has been here: boot prints between the store, the pit and the drivers' places, the tracks of the store's rover, and the
 * cables that bring power to the lamps. Thin strips just over the ground that make what is under them darker or lighter.
 */

import * as THREE from "three";
import { HIGH_GLSL } from "./Ground";
import { SUN } from "./heaven";
import { ROVER, SHOP, makeRandom } from "./layout";

/** The picture they all share: how high each spot is (0.5 = as high as the ground). A boot, the rover's tread, and a cable. */
const [WIDTH, HEIGHT] = [512, 256];
type Cell = [number, number, number, number];
const BOOT: Cell = [0, 0, 112, 256];
const TREAD: Cell = [128, 0, 256, 128];
const CABLE: Cell = [128, 192, 256, 32];

const gray = (level: number) => `rgb(${level}, ${level}, ${level})`;

function draw(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [WIDTH, HEIGHT];
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = gray(128);
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // A left boot, its toes up: pushed in, a rim around it, and bars that stick up between what was pressed
  const sole = (grow: number) => {
    ctx.beginPath();
    ctx.ellipse(58, 80, 33 + grow, 60 + grow, -0.06, 0, 7);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(54, 198, 24 + grow, 36 + grow, 0, 0, 7);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(52, 140, 22 + grow, 50 + grow, 0.02, 0, 7);
    ctx.fill();
  };
  ctx.filter = "blur(5px)";
  ctx.fillStyle = gray(156);
  sole(7);
  ctx.filter = "blur(2px)";
  ctx.fillStyle = gray(56);
  sole(0);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(58, 80, 28, 55, -0.06, 0, 7);
  ctx.ellipse(54, 198, 19, 31, 0, 0, 7);
  ctx.clip();
  ctx.filter = "blur(1px)";
  ctx.strokeStyle = gray(82);
  ctx.lineWidth = 5;
  for (let y = 34; y < 236; y += 17) {
    ctx.beginPath();
    ctx.moveTo(18, y + 5);
    ctx.lineTo(56, y - 5);
    ctx.lineTo(96, y + 5);
    ctx.stroke();
  }
  ctx.restore();

  // The rover's tread: cleats across, and a soft rim along both sides. It repeats to the right
  const [x, , wide, high] = TREAD;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, 0, wide, high);
  ctx.clip();
  ctx.filter = "blur(6px)";
  ctx.fillStyle = gray(154);
  ctx.fillRect(x - 20, 10, wide + 40, high - 20);
  ctx.filter = "blur(3px)";
  ctx.fillStyle = gray(84);
  ctx.fillRect(x - 20, 24, wide + 40, high - 48);
  ctx.filter = "blur(2px)";
  ctx.fillStyle = gray(40);
  for (let i = -1; i < 9; i++) {
    ctx.beginPath();
    ctx.roundRect(x + i * 32 + 6, 27, 16, high - 54, 4);
    ctx.fill();
  }
  ctx.restore();

  // A cable is round
  for (let i = 0; i < CABLE[3]; i++) {
    const across = (i + 0.5) / CABLE[3];
    const on = Math.abs(across * 2 - 1);
    ctx.fillStyle = gray(on > 0.86 ? 128 : 255);
    ctx.fillRect(CABLE[0], CABLE[1] + i, CABLE[2], 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

type Spot = [number, number];
/** The way someone in the pit looks: at the cart. */
const PIT_LOOK = 0.9;

const smooth = (line: Spot[]) =>
  new THREE.CatmullRomCurve3(
    line.map(([x, y]) => new THREE.Vector3(x, y, 0)),
    false,
    "centripetal"
  );
const [PRINT, TRACK, WIRE] = [0, 1, 2];

/**
 * Collects strips: corners in the field's frame, where they are in the picture, which way they go, how much of them shows (less
 * than 0 = mirrored), and what they are.
 */
class Strips {
  private corners: number[] = [];
  private index: number[] = [];

  private corner(at: Spot, uv: Spot, along: Spot, show: number, kind: number): number {
    this.corners.push(...at, uv[0] / WIDTH, 1 - uv[1] / HEIGHT, ...along, show, kind);
    return this.corners.length / 8 - 1;
  }

  /** One print. */
  boot(at: Spot, heading: number, left: boolean, show: number) {
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const [x, y, w, h] = BOOT;
    const [half, long] = [0.08, 0.178];
    const ids = [
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1]
    ].map(([forward, side]) =>
      this.corner(
        [at[0] + c * forward * long - s * side * half, at[1] + s * forward * long + c * side * half],
        [x + 2 + (w - 4) * (((left ? -side : side) + 1) / 2), y + (h * (1 - forward)) / 2],
        [c, s],
        left ? show : -show,
        PRINT
      )
    );
    this.index.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
  }

  /** Along a smooth line, `off` to its left. @param repeat About how many meters the picture is long. */
  ribbon(
    line: Spot[],
    wide: number,
    off: number,
    cell: Cell,
    repeat: number,
    kind: number,
    show: (t: number) => number
  ) {
    const curve = smooth(line);
    const PIECES = 3;
    const steps = Math.max(1, Math.round(curve.getLength() / repeat)) * PIECES;
    const [x, y, w, h] = cell;
    for (let i = 0; i < steps; i++) {
      // Each piece has its own four corners, because the picture starts again
      const [a, b] = [0, 1].map((end) => {
        const t = (i + end) / steps;
        const [p, d] = [curve.getPointAt(t), curve.getTangentAt(t)];
        return [1, -1].map((side) => {
          const out = off + side * wide * 0.5;
          const uv: Spot = [x + (((i % PIECES) + end) / PIECES) * w, y + (h * (1 - side)) / 2];
          return this.corner([p.x - d.y * out, p.y + d.x * out], uv, [d.x, d.y], show(t), kind);
        });
      });
      this.index.push(a[0], a[1], b[0], b[0], a[1], b[1]);
    }
  }

  geometry(): THREE.BufferGeometry {
    const all = new THREE.InterleavedBuffer(new Float32Array(this.corners), 8);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.InterleavedBufferAttribute(all, 2, 0));
    geometry.setAttribute("uv", new THREE.InterleavedBufferAttribute(all, 2, 2));
    geometry.setAttribute("along", new THREE.InterleavedBufferAttribute(all, 2, 4));
    geometry.setAttribute("show", new THREE.InterleavedBufferAttribute(all, 2, 6));
    geometry.setIndex(this.index);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 13);
    return geometry;
  }
}

/** Someone walks from place to place. */
function walk(strips: Strips, line: Spot[], random: () => number, show = 1) {
  const curve = smooth(line);
  const steps = Math.round(curve.getLength() / 0.58);
  for (let i = 0; i <= steps; i++) {
    const p = curve.getPointAt(i / steps);
    const d = curve.getTangentAt(i / steps);
    const left = i % 2 === 0;
    const side = (left ? 1 : -1) * (0.1 + 0.03 * random());
    const heading = Math.atan2(d.y, d.x) + (left ? 1 : -1) * (0.1 + 0.12 * random());
    const at: Spot = [p.x - d.y * side + 0.05 * random(), p.y + d.x * side + 0.05 * random()];
    strips.boot(at, heading, left, show * (0.7 + 0.3 * random()));
  }
}

/** Someone stands and waits: prints close together, any way around. */
function wait(strips: Strips, [x, y]: Spot, heading: number, random: () => number, times = 4) {
  for (let i = 0; i < times; i++) {
    const [a, b] = [x + (random() - 0.5) * 0.7, y + (random() - 0.5) * 0.7];
    const turn = heading + (random() - 0.5) * 0.9;
    for (const left of [true, false]) {
      const side = left ? 0.12 : -0.12;
      strips.boot([a - Math.sin(turn) * side, b + Math.cos(turn) * side], turn + side, left, 0.55 + 0.4 * random());
    }
  }
}

export default class Marks {
  readonly mesh: THREE.Mesh;

  /** @param uniforms The ground's. */
  constructor(uniforms: Record<string, THREE.IUniform>) {
    const strips = new Strips();
    const random = makeRandom(1969);
    const front: Spot = [Math.cos(SHOP.turn), Math.sin(SHOP.turn)];
    /** To the right along the store's front, and in front of it. */
    const street = (u: number, w: number): Spot => [
      SHOP.x + front[0] * (w + SHOP.depth / 2) - front[1] * u,
      SHOP.y + front[1] * (w + SHOP.depth / 2) + front[0] * u
    ];

    // The rover came from the pit, around the field, and it goes the other way around now and then
    const heading: Spot = [Math.cos(ROVER.turn), Math.sin(ROVER.turn)];
    const home: Spot = [ROVER.x - heading[0] * 0.45, ROVER.y - heading[1] * 0.45];
    const trips: [Spot[], number][] = [
      [[home, [-6.0, 5.0], [-4.1, 4.2], [-1.5, 3.65], [1.5, 3.65], [3.4, 4.0], [4.8, 4.45]], 0.9],
      [
        [
          [-9.2, 4.6],
          [-7.4, 2.4],
          [-6.5, 0],
          [-6.4, -2.8],
          [-4.7, -5.3],
          [-1.2, -6.4],
          [2.8, -6.3],
          [5.6, -4.9],
          [6.9, -2.2],
          [7.1, 1.0],
          [6.9, 3.6]
        ],
        0.75
      ]
    ];
    for (const [line, show] of trips)
      for (const side of [-0.31, 0.31])
        strips.ribbon(line, 0.17, side, TREAD, 0.34, TRACK, (t) => show * Math.min(1, t * 14, (1 - t) * 14));

    // Everyone gets something to eat first
    const door = street(0.74, 2.35);
    walk(strips, [door, [-2.5, 5.6], [-3.3, 3.6], [-3.5, 1.7], [-3.35, 0.5]], random);
    walk(strips, [[-3.1, 3.2], [-2.75, 5.0], street(0.3, 2.4)], random, 0.8);
    walk(strips, [door, [0.2, 6.2], [2.9, 5.9], [4.6, 5.2]], random);
    walk(
      strips,
      [
        [5.0, 4.9],
        [3.7, 3.4],
        [3.45, 1.8],
        [3.4, 0.5]
      ],
      random
    );
    walk(
      strips,
      [
        [3.5, -0.8],
        [3.4, -2.4],
        [2.9, -3.6],
        [2.5, -5.2]
      ],
      random,
      0.8
    );
    walk(
      strips,
      [
        [-3.4, -0.7],
        [-3.5, -2.2],
        [-2.9, -3.4],
        [-2.4, -5.3]
      ],
      random,
      0.8
    );
    // In front of the audience, to have a look at the robots
    walk(
      strips,
      [
        [-3.7, -2.5],
        [-2.0, -2.8],
        [0.1, -2.65],
        [2.1, -2.85],
        [3.8, -2.3]
      ],
      random,
      0.9
    );
    wait(strips, [-1.3, -2.85], Math.PI / 2, random, 3);
    wait(strips, [1.2, -2.8], Math.PI / 2 + 0.2, random, 2);
    wait(strips, [-3.3, 0.1], 0, random);
    wait(strips, [3.3, 0], Math.PI, random);
    wait(strips, [5.1, 5.0], PIT_LOOK, random, 3);
    wait(strips, street(0.5, 2.6), SHOP.turn + Math.PI, random, 3);
    wait(strips, [-2.2, -5.5], Math.PI / 2, random, 3);
    wait(strips, [2.3, -5.5], Math.PI / 2, random, 3);

    // Power: from the store to the field, on to the pit, and to the masts
    const plug: Spot = street(-2.95, 1.1);
    const cables: Spot[][] = [
      [plug, [-6.4, 5.9], [-5.6, 4.6], [-4.95, 3.9]],
      [
        [-4.85, 3.6],
        [-3.9, 3.0],
        [-2.6, 2.35],
        [-1.98, 2.02]
      ],
      [
        [4.85, 3.65],
        [3.8, 2.9],
        [2.7, 2.5],
        [2.0, 2.02]
      ],
      [
        [4.95, 3.85],
        [5.8, 4.1],
        [6.8, 4.3],
        [7.3, 4.95]
      ]
    ];
    for (const line of cables) strips.ribbon(line, 0.034, 0, CABLE, 0.3, WIRE, () => 1);

    this.mesh = new THREE.Mesh(
      strips.geometry(),
      new THREE.ShaderMaterial({
        uniforms: { ...uniforms, marks: { value: draw() } },
        transparent: true,
        depthWrite: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        // What is there already, times twice this: gray leaves it as it is
        blending: THREE.CustomBlending,
        blendSrc: THREE.DstColorFactor,
        blendDst: THREE.SrcColorFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
        vertexShader: `
          uniform vec3 viewer;
          uniform sampler2D nearLight;
          attribute vec2 along;
          attribute vec2 show;
          varying vec2 vAt;
          varying vec2 vSun;
          varying vec3 vShow;
          ${HIGH_GLSL}
          void main() {
            vec3 p = vec3(position.xy, groundAt(position.xy) + 0.006);
            vAt = uv;
            // Where the sun comes from, the way the picture lies
            vec2 sun = vec2(${SUN.x.toFixed(4)}, ${SUN.y.toFixed(4)}) * ${(1 / Math.hypot(SUN.x, SUN.y)).toFixed(4)};
            float right = dot(sun, vec2(along.y, -along.x)), ahead = dot(sun, along);
            vSun = show.y > 0.5 ? vec2(ahead, -right) : vec2(right * sign(show.x), ahead);
            float lit = textureLod(nearLight, position.xy / 32.0 + 0.5, 1.0).r;
            vShow = vec3(abs(show.x) * (1.0 - smoothstep(9.0, 22.0, distance(viewer, p))), show.y, lit);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: `
          uniform sampler2D marks;
          varying vec2 vAt;
          varying vec2 vSun;
          varying vec3 vShow;
          void main() {
            float here = texture2D(marks, vAt).r;
            vec3 c = vec3(1.0);
            if (vShow.y > 1.5) {
              c = mix(vec3(1.0), vec3(0.16, 0.15, 0.18), smoothstep(0.55, 0.9, here));
            } else {
              vec2 e = vec2(1.5 / ${WIDTH.toFixed(1)}, 1.5 / ${HEIGHT.toFixed(1)});
              vec2 slope = vec2(texture2D(marks, vAt + vec2(e.x, 0.0)).r - texture2D(marks, vAt - vec2(e.x, 0.0)).r,
                texture2D(marks, vAt + vec2(0.0, e.y)).r - texture2D(marks, vAt - vec2(0.0, e.y)).r);
              float deep = clamp((0.49 - here) * 2.7, 0.0, 1.0);
              c = mix(vec3(1.0), vec3(0.34, 0.23, 0.19), deep);
              // Sides that face the sun are brighter, the others lie in their own shadow
              c *= clamp(1.0 - dot(slope, vSun) * 2.2 * vShow.z, 0.6, 1.45);
            }
            gl_FragColor = vec4(mix(vec3(0.5), 0.5 * c, vShow.x), 1.0);
          }`
      })
    );
    this.mesh.renderOrder = 1;
  }
}
