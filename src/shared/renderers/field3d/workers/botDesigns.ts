// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Three robots other teams could have built, drawn in code: our own designs, each with its own way to hold balls and to shoot. In
 * inches, in the robot's frame: x ahead, y left, z up. They fit in the 16 in square the simulation drives around (Bots.ts), and a ball
 * leaves 3.15 in ahead of the middle and 14 in up, at 66 deg.
 */

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const IN = 0.0254;

/** What is in the alliance's color: the page paints it (BotManager.ts). As bytes, like all colors in here. */
export const ALLIANCE_PAINT = [254, 1, 253];

const ALUMINUM = 0xb6b9c0;
const STEEL = 0x8f9299;
const DARK = 0x26272c;
const RUBBER = 0x3a3b40;
const BLACK = 0x15161a;
const PAPER = 0xf3ead2;

export type Sign = {
  /** Its middle (in), the way it faces, and how wide and high it is (in). */
  at: [number, number, number];
  facing: [number, number, number];
  size: [number, number];
};

export type Design = {
  solid: THREE.BufferGeometry;
  clear: THREE.BufferGeometry;
  /** Two kinds of mecanum wheels, around their own middle: front left and back right, then the others. */
  wheels: [THREE.BufferGeometry, THREE.BufferGeometry];
  /** Where the wheels are (in): this far ahead and to the side. */
  wheelAt: [number, number];
  /** Where it holds its balls (in): the first one to get in first. */
  balls: [number, number, number][];
  signs: Sign[];
};

export const WHEEL_RADIUS = 2.05;

type Point = [number, number];
type Color = number | "alliance";

/** Collects a robot's parts. */
class Bench {
  private solid: THREE.BufferGeometry[] = [];
  private clear: THREE.BufferGeometry[] = [];

  add(color: Color | "clear", geometry: THREE.BufferGeometry) {
    const part = geometry.index === null ? geometry : geometry.toNonIndexed();
    part.deleteAttribute("uv");
    const paint =
      color === "alliance"
        ? ALLIANCE_PAINT
        : new THREE.Color(color === "clear" ? 0xe6ecee : color).toArray().map((v) => Math.round(v * 255));
    const list = new Uint8Array(part.getAttribute("position").count * 3).map((_, i) => paint[i % 3]);
    part.setAttribute("color", new THREE.BufferAttribute(list, 3, true));
    (color === "clear" ? this.clear : this.solid).push(part);
  }

  /** From one corner to the other. `lean` turns it about its middle: around y (deg), nose down. */
  box(color: Color | "clear", x: Point, y: Point, z: Point, lean = 0) {
    const geometry = new THREE.BoxGeometry(x[1] - x[0], y[1] - y[0], z[1] - z[0]);
    if (lean !== 0) geometry.rotateY((lean * Math.PI) / 180);
    this.add(color, geometry.translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2));
  }

  rod(color: Color | "clear", from: number[], to: number[], radius: number, sides = 8, open = false) {
    const a = new THREE.Vector3(...from);
    const along = new THREE.Vector3(...to).sub(a);
    const geometry = new THREE.CylinderGeometry(radius, radius, along.length(), sides, 1, open);
    geometry.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize())
    );
    this.add(color, geometry.translate(...a.addScaledVector(along, 0.5).toArray()));
  }

  /**
   * A plate cut out of a sheet, `thick`, with its middle at `at` on the axis it is flat along: "y" stands along the robot (its outline
   * is x, z), "x" stands across it (y, z) and "z" lies flat (x, y).
   */
  plate(color: Color | "clear", flat: "x" | "y" | "z", at: number, thick: number, shape: THREE.Shape) {
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 7 });
    geometry.translate(0, 0, -thick / 2);
    if (flat === "y") geometry.rotateX(Math.PI / 2).translate(0, at, 0);
    if (flat === "z") geometry.translate(0, 0, at);
    if (flat === "x") geometry.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, at, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1));
    this.add(color, geometry);
  }

  /** An aluminum channel along the robot (or across it) with rows of holes, open to the inside. */
  channel(along: "x" | "y", from: number, to: number, at: number, z: number, inward: 1 | -1) {
    const holes: number[][] = [];
    for (let v = from + 0.8, i = 0; v < to - 0.5; v += 0.95, i++) holes.push([v, z, i % 2 === 0 ? 0.3 : 0.17]);
    this.plate(ALUMINUM, along === "x" ? "y" : "x", at, 0.1, cut(rounded(from, to, z - 0.94, z + 0.94, 0.15), holes));
    const deep: Point = inward > 0 ? [at, at + 1.3] : [at - 1.3, at];
    for (const edge of [-0.94, 0.86]) {
      const high: Point = [z + edge, z + edge + 0.08];
      if (along === "x") this.box(ALUMINUM, [from, to], deep, high);
      else this.box(ALUMINUM, deep, [from, to], high);
    }
  }

  /** A motor with its gearbox: `way` is where its shaft points. */
  motor(at: number[], way: number[], length = 3.6) {
    const on = (far: number) => at.map((v, k) => v + way[k] * far);
    this.rod(DARK, on(-length), on(-1.25), 0.7, 12);
    this.rod(STEEL, on(-1.25), on(0), 0.72, 12);
    this.rod(STEEL, on(0), on(0.7), 0.16, 6);
    this.box(BLACK, ...around(on(-length - 0.12), 0.34));
  }

  /** Flexible wheels on a shaft across the robot. */
  roller(color: Color, x: number, z: number, half: number, radius: number, wheels: number, wide = 0.55) {
    this.rod(STEEL, [x, -half - 0.35, z], [x, half + 0.35, z], 0.16, 6);
    for (let i = 0; i < wheels; i++) {
      const y = wheels === 1 ? 0 : -half + 0.5 + ((2 * half - 1) * i) / (wheels - 1);
      const star = new THREE.Shape();
      for (let k = 0; k < 24; k++) {
        const r = k % 3 < 2 ? radius : radius * 0.8;
        const turn = ((k + i * 0.7) * Math.PI) / 12;
        star[k === 0 ? "moveTo" : "lineTo"](x + r * Math.cos(turn), z + r * Math.sin(turn));
      }
      this.plate(color, "y", y, wide, star);
    }
  }

  /** A curved strip around an axle across the robot, from one angle to another (deg, 0 = ahead, 90 = up). */
  hood(color: Color | "clear", x: number, z: number, radius: number, from: number, to: number, half: number) {
    const shape = new THREE.Shape();
    const steps = 9;
    const point = (r: number, i: number): Point => {
      const turn = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
      return [x + r * Math.cos(turn), z + r * Math.sin(turn)];
    };
    shape.moveTo(...point(radius, 0));
    for (let i = 1; i <= steps; i++) shape.lineTo(...point(radius, i));
    for (let i = steps; i >= 0; i--) shape.lineTo(...point(radius + 0.14, i));
    this.plate(color, "y", 0, half * 2, shape);
  }

  /** A belt around two pulleys, beside a plate. */
  belt(a: Point, b: Point, radius: number, y: number) {
    const way = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const loop = (r: number) => {
      const points: Point[] = [];
      for (const [end, turn] of [
        [b, way - Math.PI / 2],
        [a, way + Math.PI / 2]
      ] as const)
        for (let i = 0; i <= 6; i++) {
          const angle = turn + (i / 6) * Math.PI;
          points.push([end[0] + r * Math.cos(angle), end[1] + r * Math.sin(angle)]);
        }
      return points;
    };
    const shape = new THREE.Shape(loop(radius + 0.1).map((p) => new THREE.Vector2(...p)));
    shape.holes.push(new THREE.Path(loop(radius).map((p) => new THREE.Vector2(...p))));
    this.plate(BLACK, "y", y, 0.32, shape);
    for (const [x, z] of [a, b]) this.rod(ALUMINUM, [x, y - 0.2, z], [x, y + 0.2, z], radius - 0.02, 12);
  }

  /** The computer, and a battery with its strap. */
  electronics(hub: number[], battery: number[]) {
    this.box(0x4b4f58, ...around(hub, 2.6, 2, 0.55));
    this.box(DARK, ...around([hub[0], hub[1], hub[2] + 0.6], 1.9, 1.5, 0.08));
    for (const side of [-1, 1])
      for (let i = 0; i < 4; i++)
        this.box(PAPER, ...around([hub[0] - 1.8 + i * 1.2, hub[1] + side * 1.8, hub[2] + 0.62], 0.32, 0.18, 0.12));
    this.box(BLACK, ...around(battery, 1.05, 2.7, 1.0));
    this.box(0xe0a11c, ...around([battery[0], battery[1], battery[2] + 0.2], 1.09, 0.5, 0.85));
  }

  wire(color: number, points: number[][], radius = 0.09) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    this.add(color, new THREE.TubeGeometry(curve, points.length * 4, radius, 5));
  }

  /** The plates its number is on, in the alliance's color, each on two short rods. */
  signs(list: Sign[]) {
    for (const { at, facing, size } of list) {
      const out = new THREE.Vector3(...facing).normalize();
      const right = new THREE.Vector3(0, 0, 1).cross(out).normalize();
      const up = out.clone().cross(right);
      const plate = new THREE.BoxGeometry(size[0] + 0.3, size[1] + 0.3, 0.22).translate(0, 0, -0.14);
      plate.applyMatrix4(new THREE.Matrix4().makeBasis(right, up, out).setPosition(...at));
      this.add("alliance", plate);
      for (const side of [-0.3, 0.3]) {
        const from = new THREE.Vector3(...at).addScaledVector(right, side * size[0]);
        this.rod(DARK, from.toArray(), from.clone().addScaledVector(out, -1.3).toArray(), 0.2, 6);
      }
    }
  }

  /** Everything solid, in meters. */
  finishSolid(): THREE.BufferGeometry {
    return mergeGeometries(this.solid)!.scale(IN, IN, IN);
  }

  finishClear(): THREE.BufferGeometry {
    return mergeGeometries(this.clear)!.scale(IN, IN, IN);
  }
}

function around([x, y, z]: number[], hx: number, hy = hx, hz = hx): [Point, Point, Point] {
  return [
    [x - hx, x + hx],
    [y - hy, y + hy],
    [z - hz, z + hz]
  ];
}

/** An outline with its corners rounded off. */
function outline(points: Point[], radius: number): THREE.Shape {
  const shape = new THREE.Shape();
  points.forEach((p, i) => {
    const [a, b] = [points[(i + points.length - 1) % points.length], points[(i + 1) % points.length]];
    const near = (q: Point): Point => {
      const far = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const t = Math.min(0.5, radius / far);
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    };
    shape[i === 0 ? "moveTo" : "lineTo"](...near(a));
    // Two short sides instead of a curve
    const [s, e] = [near(a), near(b)];
    shape.lineTo((s[0] + 2 * p[0] + e[0]) / 4, (s[1] + 2 * p[1] + e[1]) / 4);
    shape.lineTo(...e);
  });
  return shape;
}

const rounded = (x0: number, x1: number, y0: number, y1: number, radius: number) =>
  outline(
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1]
    ],
    radius
  );

/** Round holes (x, y, radius) and any others. */
function cut(shape: THREE.Shape, round: number[][], others: Point[][] = []): THREE.Shape {
  for (const [x, y, r] of round) {
    const sides = r < 0.25 ? 6 : r < 0.6 ? 8 : 16;
    const hole = Array.from({ length: sides }, (_, i) => {
      const turn = (-i / sides) * 2 * Math.PI;
      return new THREE.Vector2(x + r * Math.cos(turn), y + r * Math.sin(turn));
    });
    shape.holes.push(new THREE.Path(hole));
  }
  for (const points of others) shape.holes.push(new THREE.Path(outline(points, 0.3).getPoints(1)));
  return shape;
}

/**
 * A wheel of slanted rollers between two plates, its axle along y. `hand` = which way they slant: seen from above, all four make an X.
 */
function mecanum(hand: 1 | -1, plates: Color): THREE.BufferGeometry {
  const bench = new Bench();
  const count = 9;
  const far = WHEEL_RADIUS - 0.43;
  const slant = Math.SQRT1_2;
  // Fat in the middle, so that all of them together are round
  const profile = [-0.92, -0.46, 0.46, 0.92].map(
    (s) => new THREE.Vector2(WHEEL_RADIUS - Math.sqrt(far * far + (s * s) / 2), s)
  );
  profile.unshift(new THREE.Vector2(0.001, -0.92));
  profile.push(new THREE.Vector2(0.001, 0.92));
  for (let i = 0; i < count; i++) {
    const turn = (i / count) * 2 * Math.PI;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const along = new THREE.Vector3(-s * slant, hand * slant, c * slant);
    const roller = new THREE.LatheGeometry(profile, 7);
    roller.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along));
    bench.add(RUBBER, roller.translate(c * far, 0, s * far));
  }
  for (const side of [-1, 1]) {
    // A plate with a tab out to each roller's end
    const shape = new THREE.Shape();
    for (let i = 0; i < count * 4; i++) {
      const k = i % 4;
      const turn = ((Math.floor(i / 4) + [0.02, 0.3, 0.36, 0.96][k] + side * hand * 0.16) / count) * 2 * Math.PI;
      const r = k < 2 ? 1.72 : 1.3;
      shape[i === 0 ? "moveTo" : "lineTo"](r * Math.cos(turn), r * Math.sin(turn));
    }
    const holes = Array.from({ length: 5 }, (_, i) => [0.8 * Math.cos(i * 1.2566), 0.8 * Math.sin(i * 1.2566), 0.27]);
    bench.plate(plates, "y", side * 0.68, 0.09, cut(shape, holes));
  }
  bench.rod(STEEL, [0, -0.78, 0], [0, 0.78, 0], 0.36, 10);
  return bench.finishSolid();
}

/** Four motors, seen between the plates. */
function driveMotors(bench: Bench, x: number, y: number) {
  for (const side of [-1, 1]) {
    bench.motor([-x, side * y, WHEEL_RADIUS], [0, side, 0]);
    // The front ones lie along the robot, or the balls couldn't get in
    bench.motor([x - 0.9, side * (y - 0.75), WHEEL_RADIUS + 0.1], [1, 0, 0]);
    bench.box(BLACK, ...around([x, side * (y - 0.75), WHEEL_RADIUS + 0.1], 0.75, 0.7, 0.75));
  }
}

const sides = [-1, 1] as const;

/** Aluminum channels, a ramp up to a clear box, and a wheel with a hood at the front. */
function ramp(): Design {
  const bench = new Bench();
  const accent = 0xff8a1c;
  driveMotors(bench, 5, 4.9);
  for (const side of sides) {
    bench.channel("x", -7.8, 7.4, side * 6.1, 2.2, side > 0 ? -1 : 1);
    // Fenders in the alliance's color
    bench.box("alliance", [-7.9, 7.9], [side * 7.15 - 0.8, side * 7.15 + 0.8], [4.42, 4.56]);
    for (const x of [-7.2, 0, 7.2])
      bench.box(ALUMINUM, [x - 0.4, x + 0.4], around([0, side * 6.25, 0], 0.2)[1], [3.1, 4.42]);
    // The arms that hold the intake
    const arm = outline(
      [
        [1.6, 3.2],
        [6.2, 2.2],
        [7.9, 2.7],
        [7.9, 4.1],
        [5.6, 6.2],
        [2.0, 5.4]
      ],
      0.7
    );
    bench.plate(
      accent,
      "y",
      side * 5.35,
      0.22,
      cut(arm, [
        [6.85, 3.3, 0.3],
        [4.6, 5.1, 0.3],
        [3, 4.4, 0.45]
      ])
    );
    // Corner posts of the box, and its clear sides
    for (const x of [-7.3, 1.2])
      bench.box(ALUMINUM, [x - 0.25, x + 0.25], around([0, side * 4.65, 0], 0.25)[1], [3.1, 11.4]);
    bench.box("clear", [-7.2, 1.1], around([0, side * 4.75, 0], 0.05)[1], [4.4, 11.2]);
    bench.box(ALUMINUM, [-7.5, 1.4], around([0, side * 4.65, 0], 0.25)[1], [11.2, 11.6]);
    // What holds the shooter
    const mount = outline(
      [
        [1.3, 3.2],
        [4.4, 3.2],
        [6.9, 9.4],
        [7.9, 12.4],
        [6.6, 14.6],
        [2.4, 15.6],
        [0.7, 14.6],
        [0.7, 9]
      ],
      0.8
    );
    const holes = [[5.98, 12.74, 0.45], [3.4, 7.4, 0.72], ...ring(5.98, 12.74, 1.15, 0.3)];
    const windows: Point[][] = [
      [
        [1.9, 4.1],
        [3.8, 4.1],
        [4.4, 5.8],
        [1.7, 5.8]
      ],
      [
        [1.4, 9.1],
        [2.5, 8.8],
        [5.1, 9.2],
        [5.4, 10.1],
        [3.7, 11.3],
        [1.4, 11.0]
      ],
      [
        [1.4, 11.9],
        [3.2, 12.1],
        [3.0, 14.1],
        [1.5, 14.3]
      ]
    ];
    bench.plate(PAPER, "y", side * 1.95, 0.2, cut(mount, holes, windows));
    bench.rod(STEEL, [5.98, side * 1.7, 12.74], [5.98, side * 2.3, 12.74], 0.4, 10);
  }
  bench.channel("y", -6, 6, -7.7, 2.2, 1);
  bench.channel("y", -6, 6, -0.9, 2.2, -1);
  bench.box("clear", [-7.45, -7.35], [-4.6, 4.6], [4.4, 11.2]);
  bench.box("clear", [1.15, 1.25], [-4.6, 4.6], [6.4, 11.2]);
  bench.box(ALUMINUM, [-7.5, -7.1], [-4.6, 4.6], [11.2, 11.6]);
  bench.box(ALUMINUM, [-7.2, 1.2], [-4.6, 4.6], [4.2, 4.36], -3);
  // Up from the floor
  bench.box(DARK, [1.4, 7.3], [-5.1, 5.1], [1.9, 2.02], 24);
  bench.roller(accent, 6.85, 3.3, 5.1, 1.15, 6);
  bench.roller(RUBBER, 4.6, 5.1, 5.1, 0.95, 5);
  // The shooter: a wheel, and a hood behind the ball
  bench.rod(RUBBER, [5.98, -1.05, 12.74], [5.98, 1.05, 12.74], 2.0, 22);
  for (const side of sides) bench.rod(ALUMINUM, [5.98, side * 1.05, 12.74], [5.98, side * 1.2, 12.74], 1.2, 14);
  bench.hood(accent, 5.98, 12.74, 4.55, 212, 150, 1.8);
  for (const [x, z] of [
    [1.4, 10.8],
    [3.1, 4],
    [6.6, 10.5]
  ])
    bench.rod(ALUMINUM, [x, -1.9, z], [x, 1.9, z], 0.2, 6);
  bench.motor([3.4, -2.05, 7.4], [0, 1, 0], 3.4);
  bench.belt([3.4, 7.4], [5.98, 12.74], 0.62, 2.35);
  bench.electronics([-4.6, 0, 3.6], [-1.2, 0, 3.2]);
  bench.wire(0xd9b01f, [
    [-4.6, 2, 4],
    [-3, 4.1, 3.8],
    [0.4, 4.3, 4.6],
    [1.4, 3.4, 6.2],
    [3.2, 3, 6.6]
  ]);
  bench.wire(DARK, [
    [-4.6, -2, 4],
    [-6.8, -4, 4.2],
    [-7, -5.4, 3.4]
  ]);
  const signs: Sign[] = sides.map((side) => ({
    at: [-3, side * 7.35, 7.2],
    facing: [0, side, 0.35],
    size: [7.6, 3.1]
  }));
  bench.signs(signs);
  return {
    solid: bench.finishSolid(),
    clear: bench.finishClear(),
    wheels: [mecanum(-1, ALUMINUM), mecanum(1, ALUMINUM)],
    wheelAt: [5, 7.15],
    balls: [
      [-5.2, -2.2, 6.2],
      [-5.3, 2.2, 6.2],
      [-1.4, -2.1, 6.3],
      [-2.6, 1.0, 8.9]
    ],
    signs
  };
}

/** Black plates with cutouts, balls on top of each other in a clear tube, and two wheels that squeeze them out. */
function tower(): Design {
  const bench = new Bench();
  const accent = 0xf2c81e;
  driveMotors(bench, 5, 5.5);
  for (const side of sides) {
    const plate = (tall: number) =>
      outline(
        [
          [-7.9, 0.7],
          [7.9, 0.7],
          [7.9, 2.9],
          [6.4, tall],
          [-6.6, tall],
          [-7.9, 3.4]
        ],
        0.6
      );
    const spokes = (x: number): Point[][] =>
      [0, 1, 2, 3, 4, 5].map((i) => {
        const [a, b] = [(i * Math.PI) / 3 + 0.14, ((i + 1) * Math.PI) / 3 - 0.14];
        const on = (r: number, turn: number): Point => [x + r * Math.cos(turn), 2.05 + r * 0.8 * Math.sin(turn)];
        return [on(0.55, a + 0.2), on(1.75, a), on(1.75, b), on(0.55, b - 0.2)];
      });
    const middle: Point[][] = [
      [
        [-2.6, 1.2],
        [-1.2, 3.9],
        [-2.6, 3.9]
      ],
      [
        [-2.1, 1.2],
        [2.1, 1.2],
        [0, 3.6]
      ].slice() as Point[],
      [
        [2.6, 1.2],
        [2.6, 3.9],
        [1.2, 3.9]
      ]
    ];
    bench.plate(
      BLACK,
      "y",
      side * 7.86,
      0.14,
      cut(
        plate(4.6),
        [
          [-5, 2.05, 0.2],
          [5, 2.05, 0.2]
        ],
        [...spokes(-5), ...spokes(5), ...middle]
      )
    );
    bench.plate(
      BLACK,
      "y",
      side * 5.85,
      0.14,
      cut(plate(4.6), [
        [-5, 2.05, 0.4],
        [5, 2.05, 0.4],
        [0, 2.6, 1.1]
      ])
    );
    for (const [x, z] of [
      [-7.3, 1.2],
      [-7.3, 3.2],
      [-2.9, 4.2],
      [2.9, 4.2],
      [7.3, 1.2],
      [7.2, 2.7],
      [0, 1.1]
    ])
      bench.rod(ALUMINUM, [x, side * 5.85, z], [x, side * 7.95, z], 0.2, 6);
    // Its alliance's color on the edge
    bench.box("alliance", [-6.5, 6.3], [side * 6.85 - 1.05, side * 6.85 + 1.05], [4.6, 4.74]);
    // The posts around the tube
    for (const x of [-2.1, 2.9]) {
      bench.box(ALUMINUM, [x - 0.4, x + 0.4], [side * 2.5 - 0.4, side * 2.5 + 0.4], [2, 11.6]);
      bench.box(DARK, [x - 0.42, x + 0.42], [side * 2.5 - 0.1, side * 2.5 + 0.1], [2, 11.5]);
      // Braces out to the plates
      bench.rod(BLACK, [x < 0 ? -6 : 5.4, side * 5.4, 4.7], [x, side * 2.7, 9.6], 0.17, 6);
    }
    // The shooter's sides
    const mount = outline(
      [
        [-2.6, 11.9],
        [5.4, 11.9],
        [6.9, 12.2],
        [6.7, 13.4],
        [4.4, 14.9],
        [0.4, 16],
        [-1.6, 15.4],
        [-2.8, 13.4]
      ],
      0.7
    );
    bench.plate(
      BLACK,
      "y",
      side * 1.95,
      0.16,
      cut(mount, [
        [5.35, 12.9, 0.3],
        [0.45, 14.2, 0.3],
        [2.9, 13.2, 0.55],
        [-1.3, 13.2, 0.55]
      ])
    );
  }
  bench.plate(
    BLACK,
    "x",
    -7.4,
    0.14,
    cut(
      rounded(-5.8, 5.8, 0.8, 4.2, 0.5),
      [],
      [
        [
          [-5.2, 1.2],
          [-2.2, 1.2],
          [-5.2, 3.8]
        ],
        [
          [-4.6, 3.8],
          [-1.6, 1.2],
          [1.6, 1.2],
          [4.6, 3.8]
        ].slice() as Point[],
        [
          [5.2, 1.2],
          [5.2, 3.8],
          [2.2, 1.2]
        ]
      ]
    )
  );
  bench.plate(
    BLACK,
    "z",
    4.5,
    0.14,
    cut(rounded(-7.2, -2.4, -5.8, 5.8, 0.6), [
      [-3.2, 4.8, 0.4],
      [-3.2, -4.8, 0.4]
    ])
  );
  bench.plate(BLACK, "z", 1.2, 0.14, rounded(-6.8, 2.6, -4.2, 4.2, 0.6));
  // The tube, with a ring at each end
  bench.rod("clear", [0.4, 0, 3.2], [0.4, 0, 11.4], 1.95, 20, true);
  for (const z of [3.2, 7.3, 11.3])
    bench.plate(accent, "z", z, 0.3, cut(new THREE.Shape(circle(0.4, 0, 2.25, 20)), [[0.4, 0, 1.96]]));
  // It turns on a big gear
  const teeth = Array.from({ length: 72 }, (_, i) => {
    const r = i % 2 === 0 ? 4.3 : 4.05;
    return new THREE.Vector2(0.4 + r * Math.cos((i * Math.PI) / 36), r * Math.sin((i * Math.PI) / 36));
  });
  bench.plate(accent, "z", 11.62, 0.24, cut(new THREE.Shape(teeth), [[0.4, 0, 2.0]]));
  bench.plate(BLACK, "z", 11.86, 0.14, cut(new THREE.Shape(circle(0.4, 0, 4.4, 26)), [[0.4, 0, 2.0]]));
  // Two wheels, one on each side of the ball
  for (const [x, z, color] of [
    [5.35, 12.9, accent],
    [0.45, 14.2, accent]
  ]) {
    bench.rod(DARK, [x, -0.3, z], [x, 0.3, z], 1.15, 16);
    for (const side of sides) {
      bench.rod(color, [x, side * 0.25, z], [x, side * 1.3, z], 1.35, 18);
      bench.rod(DARK, [x, side * 1.3, z], [x, side * 1.5, z], 0.95, 12);
    }
    bench.rod(STEEL, [x, -2.3, z], [x, 2.3, z], 0.16, 6);
  }
  bench.motor([-1.3, 2.05, 13.2], [0, -1, 0], 3);
  bench.belt([-1.3, 13.2], [0.45, 14.2], 0.45, -2.25);
  // Intake: a drum with flaps on two arms
  for (const side of sides) {
    const arm = outline(
      [
        [2.6, 3.6],
        [6.4, 1.9],
        [7.9, 2.2],
        [7.9, 3.5],
        [3.2, 5.6]
      ],
      0.5
    );
    bench.plate(
      accent,
      "y",
      side * 5.5,
      0.2,
      cut(arm, [
        [7.0, 2.75, 0.25],
        [4.6, 3.7, 0.4]
      ])
    );
  }
  bench.rod(DARK, [7.0, -5.4, 2.75], [7.0, 5.4, 2.75], 0.5, 10);
  for (let i = 0; i < 6; i++) {
    const turn = (i * Math.PI) / 3;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    for (const y of [-3.6, 0, 3.6]) {
      const flap = new THREE.BoxGeometry(0.95, 2.6, 0.12).translate(0.85, 0, 0).rotateY(-turn);
      if (7.0 + 1.3 * c < 8.2 || s !== 0) bench.add(RUBBER, flap.translate(7.0, y, 2.75));
    }
  }
  bench.box("clear", [2.0, 6.4], [-5.2, 5.2], [1.35, 1.45], 9);
  bench.electronics([-4.9, 2.6, 5.2], [-4.9, -3.0, 5.6]);
  bench.wire(0xd9b01f, [
    [-4.9, 0.9, 5.6],
    [-3.6, 0.6, 6.4],
    [-2.7, 1.8, 8.6],
    [-2.6, 2, 11],
    [-1.7, 2.6, 12.9]
  ]);
  bench.wire(DARK, [
    [-4.9, 4.4, 5.6],
    [-3, 5.2, 5.4],
    [1, 5.3, 5.0],
    [3.4, 5.2, 3.4]
  ]);
  const signs: Sign[] = [
    ...sides.map((side): Sign => ({ at: [0.2, side * 6.5, 6.6], facing: [0, side, 0.8], size: [8.4, 3.2] })),
    { at: [-7.6, 0, 6.6], facing: [-1, 0, 0.5], size: [7.2, 2.8] }
  ];
  bench.signs(signs);
  return {
    solid: bench.finishSolid(),
    clear: bench.finishClear(),
    wheels: [mecanum(-1, accent), mecanum(1, accent)],
    wheelAt: [5, 6.85],
    balls: [
      [0.4, 0, 9.6],
      [0.4, 0, 6.5],
      [0.4, 0, 3.4],
      [4.3, 0.4, 2.9]
    ],
    signs
  };
}

/** A clear drum in which a star turns the balls around to a tall shooter, and two slides at the back. */
function drum(): Design {
  const bench = new Bench();
  const accent = 0x19c3c9;
  const middle: Point = [-1.9, 0];
  driveMotors(bench, 5, 5.3);
  for (const side of sides) {
    // Rails of square tube, and a round guard around each wheel
    bench.box(ALUMINUM, [-7.8, 7.6], [side * 5.7 - 0.4, side * 5.7 + 0.4], [2.6, 3.4]);
    bench.box(ALUMINUM, [-7.8, 7.6], [side * 5.7 - 0.4, side * 5.7 + 0.4], [0.9, 1.5]);
    for (const x of [-7.4, -2.4, 2.4, 7.2])
      bench.box(ALUMINUM, [x - 0.3, x + 0.3], [side * 5.7 - 0.3, side * 5.7 + 0.3], [1.5, 2.6]);
    for (const x of [-5, 5]) {
      const guard = new THREE.Shape();
      for (let i = 0; i <= 10; i++) {
        const turn = Math.PI * (0.06 + (0.88 * i) / 10);
        guard[i === 0 ? "moveTo" : "lineTo"](x + 2.75 * Math.cos(turn), 2.05 + 2.6 * Math.sin(turn));
      }
      for (let i = 10; i >= 0; i--) {
        const turn = Math.PI * (0.06 + (0.88 * i) / 10);
        guard.lineTo(x + 2.6 * Math.cos(turn), 2.05 + 2.45 * Math.sin(turn));
      }
      bench.plate("alliance", "y", side * 7.0, 1.8, guard);
    }
    // Slides: three rails inside each other, with a crossbar on top
    bench.box(ALUMINUM, [-7.8, -6.9], [side * 5.0 - 0.45, side * 5.0 + 0.45], [3.4, 15.2]);
    bench.box(DARK, [-6.9, -6.6], [side * 5.0 - 0.3, side * 5.0 + 0.3], [3.8, 14.8]);
    bench.box(STEEL, [-6.6, -6.3], [side * 5.0 - 0.4, side * 5.0 + 0.4], [4.4, 14.4]);
    bench.rod(PAPER, [-7.0, side * 5.6, 4.2], [-7.0, side * 5.6, 14.6], 0.05, 4);
    bench.rod(DARK, [-7.0, side * 5.35, 14.6], [-7.0, side * 5.75, 14.6], 0.45, 10);
    // The shooter's tall sides
    const mount = outline(
      [
        [2.2, 3.4],
        [5.6, 3.4],
        [7.9, 11.4],
        [7.7, 13.6],
        [6.2, 14.8],
        [2.9, 15.9],
        [0.9, 14.8],
        [1.3, 10.4],
        [3.2, 9.2]
      ],
      0.7
    );
    const windows: Point[][] = [
      [
        [2.9, 4.1],
        [5.0, 4.1],
        [5.3, 5.4],
        [3.2, 5.4]
      ],
      [
        [3.8, 8.1],
        [5.6, 7.8],
        [6.6, 10.2],
        [4.4, 10.5],
        [3.9, 9.6]
      ],
      [
        [1.9, 11.2],
        [3.4, 10.8],
        [3.6, 12.2],
        [2.9, 14.2],
        [1.7, 14.2]
      ]
    ];
    const holes = [[5.98, 12.74, 0.4], [4.7, 6.6, 0.75], ...ring(5.98, 12.74, 1.15, 0.3)];
    bench.plate(accent, "y", side * 2.1, 0.24, cut(mount, holes, windows));
  }
  bench.box(ALUMINUM, [-7.6, -6.9], [-5.4, 5.4], [15.2, 15.9]);
  bench.box(ALUMINUM, [-7.8, -7.1], [-6, 6], [2.6, 3.4]);
  bench.box(ALUMINUM, [2.1, 2.7], [-5.6, 5.6], [2.6, 3.4]);
  // The drum: a floor, a clear wall and a rim. In it a star with four arms
  bench.plate(DARK, "z", 4.6, 0.2, new THREE.Shape(circle(...middle, 5.35, 28)));
  bench.rod("clear", [...middle, 4.7], [...middle, 9.2], 5.3, 28, true);
  bench.plate(accent, "z", 9.3, 0.26, cut(new THREE.Shape(circle(...middle, 5.5, 28)), [[...middle, 5.15]]));
  const star = new THREE.Shape();
  for (let i = 0; i < 32; i++) {
    const turn = (i / 32) * 2 * Math.PI;
    // Full between the balls, and hollow where one lies
    const hollow = Math.abs(Math.cos(2 * turn));
    const r = 5.0 - 3.6 * Math.pow(hollow, 0.55);
    star[i === 0 ? "moveTo" : "lineTo"](middle[0] + r * Math.cos(turn), middle[1] + r * Math.sin(turn));
  }
  bench.plate(accent, "z", 5.6, 1.4, star);
  bench.rod(STEEL, [...middle, 4.2], [...middle, 8.4], 0.3, 8);
  bench.rod(ALUMINUM, [...middle, 6.3], [...middle, 6.7], 0.8, 12);
  bench.motor([...middle, 4.4], [0, 0, 1], 2.6);
  for (const [x, y] of [
    [-6.2, 3.6],
    [-6.2, -3.6],
    [2.4, 3.6],
    [2.4, -3.6]
  ])
    bench.rod(ALUMINUM, [x, y, 3.2], [x, y, 4.6], 0.22, 6);
  // Shooter
  bench.rod(RUBBER, [5.98, -1.2, 12.74], [5.98, 1.2, 12.74], 2.0, 22);
  for (const side of sides) {
    bench.rod(accent, [5.98, side * 1.2, 12.74], [5.98, side * 1.4, 12.74], 1.45, 6);
    bench.rod(STEEL, [5.98, side * 1.4, 12.74], [5.98, side * 2.7, 12.74], 0.2, 6);
  }
  bench.hood("clear", 5.98, 12.74, 4.55, 222, 150, 1.95);
  bench.hood(DARK, 5.98, 12.74, 4.7, 222, 150, 0.28);
  for (const [x, z] of [
    [4.2, 3.9],
    [7.0, 10.4],
    [1.5, 12.6]
  ])
    bench.rod(ALUMINUM, [x, -2.1, z], [x, 2.1, z], 0.2, 6);
  bench.motor([4.7, -2.2, 6.6], [0, 1, 0], 3.2);
  bench.belt([4.7, 6.6], [5.98, 12.74], 0.6, 2.5);
  // Intake: two rows of soft wheels
  bench.roller(accent, 6.7, 3.2, 5.0, 1.2, 4, 0.8);
  bench.roller(DARK, 4.4, 5.0, 1.8, 1.0, 3, 0.8);
  bench.box(ALUMINUM, [2.6, 7.4], [-5.2, 5.2], [1.2, 1.32], 14);
  bench.electronics([-3.2, 0, 2.2], [0.6, 0, 1.9]);
  bench.wire(0xc23fb0, [
    [-5.4, 1.4, 2.8],
    [-6.4, 3.4, 3.6],
    [-6.4, 4.4, 5.4],
    [-6.2, 4.5, 8.4]
  ]);
  bench.wire(DARK, [
    [1.2, -3, 2.6],
    [2.4, -3.4, 3.8],
    [3.6, -3.2, 5.6]
  ]);
  const signs: Sign[] = [
    { at: [-8.0, 0, 12.6], facing: [-1, 0, 0], size: [8.6, 3.2] },
    ...sides.map((side): Sign => ({ at: [-4.6, side * 6.1, 12.2], facing: [0, side, 0], size: [6.6, 3] }))
  ];
  bench.signs(signs);
  const pocket = (turn: number): [number, number, number] => [
    middle[0] + 3.25 * Math.cos(turn),
    middle[1] + 3.25 * Math.sin(turn),
    6.5
  ];
  return {
    solid: bench.finishSolid(),
    clear: bench.finishClear(),
    wheels: [mecanum(-1, DARK), mecanum(1, DARK)],
    wheelAt: [5, 7.0],
    balls: [pocket(Math.PI), pocket(Math.PI / 2), pocket(-Math.PI / 2), pocket(0)],
    signs
  };
}

/** Holes around another one. */
const ring = (x: number, y: number, far: number, radius: number): number[][] =>
  [0.4, 1.66, 2.91, 4.17, 5.43].map((turn) => [x + far * Math.cos(turn), y + far * Math.sin(turn), radius]);

function circle(x: number, y: number, radius: number, sides: number): THREE.Vector2[] {
  return Array.from({ length: sides }, (_, i) => {
    const turn = (i / sides) * 2 * Math.PI;
    return new THREE.Vector2(x + radius * Math.cos(turn), y + radius * Math.sin(turn));
  });
}

export const DESIGNS: (() => Design)[] = [ramp, tower, drum];

/** A sign's corners: from the top left one, around to the right (m). */
export function signCorners({ at, facing, size: [wide, high] }: Sign): THREE.Vector3[] {
  const out = new THREE.Vector3(...facing).normalize();
  const right = new THREE.Vector3(0, 0, 1).cross(out).normalize();
  const up = out.clone().cross(right);
  const middle = new THREE.Vector3(...at);
  return [
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1]
  ].map(([a, b]) =>
    middle
      .clone()
      .addScaledVector(right, (a * wide) / 2)
      .addScaledVector(up, (b * high) / 2)
      .multiplyScalar(IN)
  );
}
