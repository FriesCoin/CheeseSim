// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * What the robot stands on behind the main menu: a wheel of cheese floating in space, a slice of it missing, with melted cheese running
 * down its side like in the name next to it. Crumbs drift around it. Our own drawing, made once in a few milliseconds.
 */

import * as THREE from "three";
import type { GraphicsMode } from "../../Preferences";
import { TEAM } from "../../team";
import { uiFont } from "../../themeColors";
import { ROUGH } from "./layers";

/** The wheel (m): how wide, how thick, and how round its edges are. */
const RADIUS = 0.56;
const THICK = 0.235;
const ROUND = 0.034;
/** Where the missing slice was: its middle, on the robot's right between its wheels, and half of how wide it is (rad). */
const SLICE = -Math.PI / 2;
const HALF_SLICE = 0.37;

/** Darker than in the name (www/boot/name.svg): the sun is bright. In it they look the same. And the paler inside. */
const YELLOW = 0xefb62a;
const LIGHT = 0xf3c95c;
const DEEP = 0xa8560e;
const RIND = 0xd48d22;
const INSIDE = 0xf0d58c;

/** Triangles are this small (m), and this much smaller again where there is something to see. */
const CELL = 0.025;
const FINER = 3;
/** A corner this near to a rim goes right on it (m): it has to be the same for every cell that has that corner. */
const SNAP = 0.0058;
const CRUMBS = 15;

/** A dent: where it is on a flat surface, and its radius (m). */
type Hole = [x: number, y: number, radius: number];
/** A spot on a surface: where it is, which ways the surface's x, its y and its outside go there, its color, and its place in the picture. */
class Spot {
  readonly at = new THREE.Vector3();
  readonly x = new THREE.Vector3();
  readonly y = new THREE.Vector3();
  readonly out = new THREE.Vector3();
  readonly color = new THREE.Color();
  /** Up here the picture is plain: no letters. */
  u = 0.5;
  v = 0.995;
}

const smooth = (from: number, to: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Always the same random numbers. */
function numbers(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Collects triangles. A corner is made once and can be in several of them. */
class Mesh3 {
  private room = 4096;
  private at = new Float32Array(this.room * 3);
  private out = new Float32Array(this.room * 3);
  private uv = new Float32Array(this.room * 2);
  private color = new Uint8Array(this.room * 3);
  private corners = 0;
  private triangles: number[] = [];

  /** @returns The corner's number. */
  corner(at: THREE.Vector3, out: THREE.Vector3, color: THREE.Color, shade: number, u: number, v: number): number {
    const i = this.corners++;
    if (i === this.room) {
      this.room *= 2;
      const grown = <T extends Float32Array | Uint8Array>(list: T, larger: T): T => {
        larger.set(list);
        return larger;
      };
      this.at = grown(this.at, new Float32Array(this.room * 3));
      this.out = grown(this.out, new Float32Array(this.room * 3));
      this.uv = grown(this.uv, new Float32Array(this.room * 2));
      this.color = grown(this.color, new Uint8Array(this.room * 3));
    }
    at.toArray(this.at, i * 3);
    out.toArray(this.out, i * 3);
    this.uv[i * 2] = u;
    this.uv[i * 2 + 1] = v;
    this.color[i * 3] = color.r * shade * 255;
    this.color[i * 3 + 1] = color.g * shade * 255;
    this.color[i * 3 + 2] = color.b * shade * 255;
    return i;
  }

  add(...corners: number[]) {
    for (const corner of corners) this.triangles.push(corner);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    const count = this.corners;
    geometry.setAttribute("position", new THREE.BufferAttribute(this.at.slice(0, count * 3), 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(this.out.slice(0, count * 3), 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(this.uv.slice(0, count * 2), 2));
    geometry.setAttribute("color", new THREE.BufferAttribute(this.color.slice(0, count * 3), 3, true));
    geometry.setIndex(this.triangles);
    return geometry;
  }
}

const deep = new THREE.Color(DEEP);
/** For everything but the wheel's side. */
const PLAIN = new Spot();

/**
 * A surface with holes in it. It is made of cells, `places` = the corners of one on the flat surface; those that touch a hole are cut up
 * finer, with corners right on its rim.
 */
function holed(
  mesh: Mesh3,
  cells: [number, number][][],
  holes: Hole[],
  fill: (spot: Spot, x: number, y: number) => void
) {
  const spot = new Spot();
  const put = (x: number, y: number, hole: Hole | null): number => {
    fill(spot, x, y);
    const { at, out, color, u, v } = spot;
    if (hole === null) return mesh.corner(at, out, color, 1, u, v);
    // A bowl: straight down at its rim, and a little flatter than half a ball
    const dx = x - hole[0];
    const dy = y - hole[1];
    const steep = Math.sqrt(Math.max(0, 1 - (dx * dx + dy * dy) / (hole[2] * hole[2])));
    const down = 0.8 * hole[2] * steep;
    at.addScaledVector(out, -down);
    out.multiplyScalar(down / 0.64 + 0.0001);
    out.addScaledVector(spot.x, -dx).addScaledVector(spot.y, -dy).normalize();
    // Less light gets to the bottom, and what does is orange by then
    const dark = 0.25 + 0.75 * steep;
    return mesh.corner(at, out, color.lerp(deep, 0.5 * dark), 1 - 0.24 * dark, u, v);
  };

  const near: Hole[] = [];
  const row = FINER + 1;
  const xs = new Float64Array(row * row);
  const ys = new Float64Array(row * row);
  /** The corners made for this cell. One on a rim is there twice: as part of the hole and of what is around it. */
  const made: number[] = [];
  /** How far a corner is from the middle of a hole near it, in that hole's radii, squared. */
  const far = (k: number, hole: Hole) => ((xs[k] - hole[0]) ** 2 + (ys[k] - hole[1]) ** 2) / (hole[2] * hole[2]);
  const corner = (k: number, hole: number): number => {
    const its = hole >= 0 && far(k, near[hole]) < 1.04 ? hole : -1;
    return (made[k * 16 + its + 1] ??= put(xs[k], ys[k], its < 0 ? null : near[its]));
  };
  const triangle = (p: number, q: number, r: number) => {
    let hole = near.length - 1;
    while (hole >= 0 && Math.min(far(p, near[hole]), far(q, near[hole]), far(r, near[hole])) >= 0.96) hole--;
    mesh.add(corner(p, hole), corner(q, hole), corner(r, hole));
  };
  for (const [a, b, c, d] of cells) {
    const mx = (a[0] + b[0] + c[0] + d[0]) / 4;
    const my = (a[1] + b[1] + c[1] + d[1]) / 4;
    const wide = Math.hypot(a[0] - c[0], a[1] - c[1]) / 2 + SNAP;
    near.length = made.length = 0;
    for (const hole of holes) if ((mx - hole[0]) ** 2 + (my - hole[1]) ** 2 < (hole[2] + wide) ** 2) near.push(hole);
    const n = near.length > 0 ? FINER : 1;
    for (let j = 0, k = 0; j <= n; j++)
      for (let i = 0; i <= n; i++, k++) {
        const [s, t] = [i / n, j / n];
        let x = (a[0] * (1 - s) + b[0] * s) * (1 - t) + (d[0] * (1 - s) + c[0] * s) * t;
        let y = (a[1] * (1 - s) + b[1] * s) * (1 - t) + (d[1] * (1 - s) + c[1] * s) * t;
        for (const [hx, hy, r] of near) {
          const from = Math.sqrt((x - hx) ** 2 + (y - hy) ** 2);
          if (Math.abs(from - r) > SNAP) continue;
          x = hx + ((x - hx) * r) / from;
          y = hy + ((y - hy) * r) / from;
        }
        xs[k] = x;
        ys[k] = y;
      }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const p = j * (n + 1) + i;
        triangle(p, p + 1, p + n + 2);
        triangle(p, p + n + 2, p + n + 1);
      }
  }
}

/** Holes of all sizes, none on top of another, as many of them as fit in `tries`. */
function scatter(
  random: () => number,
  tries: number,
  place: () => [number, number],
  sizes: [number, number],
  fits: (hole: Hole) => boolean
): Hole[] {
  const holes: Hole[] = [];
  for (let i = 0; i < tries; i++) {
    const [x, y] = place();
    // Many small ones and a few large ones, the large ones first
    const hole: Hole = [x, y, sizes[0] + (sizes[1] - sizes[0]) * Math.max(0, 1 - i / tries) * (0.5 + 0.5 * random())];
    const free = holes.every(([hx, hy, r]) => Math.hypot(x - hx, y - hy) > r + hole[2] + 0.008);
    if (free && fits(hole)) holes.push(hole);
  }
  return holes;
}

/** Where the wheel begins and ends: just past the missing slice, all the way around to it. */
const FROM = SLICE + HALF_SLICE;
const TO = SLICE - HALF_SLICE + 2 * Math.PI;

const SIDE_TOP = -ROUND;
const SIDE_LOW = ROUND - THICK;

/** The wheel itself. The texture's middle has the letters on its side; everything else takes its color from the very top. */
function makeWheel(): THREE.BufferGeometry {
  const mesh = new Mesh3();
  const random = numbers(11997);
  const [rind, inside, light] = [new THREE.Color(RIND), new THREE.Color(INSIDE), new THREE.Color(LIGHT)];
  const spots = (x: number, y: number) =>
    0.5 + 0.25 * (Math.sin(x * 23 + 2 * Math.sin(y * 31)) + Math.sin(y * 41 + x * 13));

  // Its side, unrolled: x = around it (m), y = height
  const from = FROM * RADIUS;
  const long = (TO - FROM) * RADIUS;
  const columns = Math.round(long / CELL);
  const rows = Math.round((SIDE_TOP - SIDE_LOW) / CELL);
  const side: [number, number][][] = [];
  const sideAt = (i: number, j: number): [number, number] => [
    from + (long * i) / columns,
    SIDE_LOW + ((SIDE_TOP - SIDE_LOW) * j) / rows
  ];
  for (let i = 0; i < columns; i++)
    for (let j = 0; j < rows; j++) side.push([sideAt(i, j), sideAt(i + 1, j), sideAt(i + 1, j + 1), sideAt(i, j + 1)]);
  // Over and under the letters
  const isOn = ([x, y, r]: Hole) =>
    x > from + r + 0.012 && x < from + long - r - 0.012 && y > SIDE_LOW + r + 0.004 && y < SIDE_TOP - r - 0.03;
  const free = from + long * LETTERS_TO;
  const height = () => SIDE_LOW + (SIDE_TOP - SIDE_LOW) * random();
  const large = scatter(
    random,
    40,
    () => [free + (from + long - free) * random(), height()],
    [0.014, 0.036],
    (hole) => isOn(hole) && hole[0] - hole[2] > free
  );
  const sideHoles = [
    ...large,
    ...scatter(
      random,
      150,
      () => [from + (free - from) * random(), height()],
      [0.0095, 0.025],
      (hole) =>
        isOn(hole) && hole[0] + hole[2] < free && (hole[1] - hole[2] > LETTERS[1] || hole[1] + hole[2] < LETTERS[0])
    )
  ];
  holed(mesh, side, sideHoles, (spot, x, y) => {
    const [c, s] = [Math.cos(x / RADIUS), Math.sin(x / RADIUS)];
    spot.at.set(RADIUS * c, RADIUS * s, y);
    spot.x.set(-s, c, 0);
    spot.y.set(0, 0, 1);
    spot.out.set(c, s, 0);
    spot.color
      .copy(rind)
      .lerp(light, 0.3 * spots(x * 2, y * 2))
      .lerp(deep, 0.32 * smooth(-0.12, SIDE_LOW, y));
    spot.u = (x - from) / long;
    spot.v = ((y - SIDE_LOW) / (SIDE_TOP - SIDE_LOW)) * 0.9;
  });

  // Its two rounded edges
  const steps = 4;
  const [at, out, paint] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
  for (const edge of [1, -1]) {
    paint.copy(rind).lerp(deep, edge > 0 ? 0.05 : 0.4);
    const corners: number[] = [];
    for (let i = 0; i <= columns; i++)
      for (let j = 0; j <= steps; j++) {
        const turn = FROM + ((TO - FROM) * i) / columns;
        const lean = (Math.PI * j) / 2 / steps;
        const [across, up] = [Math.sin(lean), Math.cos(lean)];
        const r = RADIUS - ROUND + ROUND * across;
        out.set(across * Math.cos(turn), across * Math.sin(turn), up * edge);
        at.set(r * Math.cos(turn), r * Math.sin(turn), ROUND * (up - 1));
        if (edge < 0) at.z = -THICK - at.z;
        corners.push(mesh.corner(at, out, paint, 1, PLAIN.u, PLAIN.v));
      }
    for (let i = 0; i < columns; i++)
      for (let j = 0; j < steps; j++) {
        const p = i * (steps + 1) + j;
        const [q, r, o] = [p + steps + 1, p + steps + 2, p + 1];
        const four = edge > 0 ? [p, r, q, p, o, r] : [p, q, r, p, r, o];
        mesh.add(...four.map((k) => corners[k]));
      }
  }

  // The top, in rings: coarse under the robot
  const top: [number, number][][] = [];
  const rings: [number, number, number][] = [
    [0, 0.12, 24],
    [0.12, 0.24, 48]
  ];
  for (let r = 0.24; r < RADIUS - ROUND - 0.001; r += (RADIUS - ROUND - 0.24) / 11)
    rings.push([r, r + (RADIUS - ROUND - 0.24) / 11, 96]);
  for (const [r0, r1, parts] of rings)
    for (let i = 0; i < parts; i++) {
      const [t0, t1] = [FROM + ((TO - FROM) * i) / parts, FROM + ((TO - FROM) * (i + 1)) / parts];
      const on = (r: number, t: number): [number, number] => [r * Math.cos(t), r * Math.sin(t)];
      top.push([on(r0, t0), on(r1, t0), on(r1, t1), on(r0, t1)]);
    }
  const topHoles = scatter(
    random,
    210,
    () => {
      const [r, t] = [0.24 + 0.18 * random(), FROM + (TO - FROM) * random()];
      return [r * Math.cos(t), r * Math.sin(t)];
    },
    [0.01, 0.036],
    ([x, y, r]) => {
      const far = Math.hypot(x, y);
      const turn = Math.atan2(y, x);
      const cut = Math.min(...[FROM, TO].map((t) => far * Math.abs(Math.sin(turn - t))));
      // Nothing for a wheel of the robot to stand over
      return far - r > 0.24 && far < 0.41 && cut > r + 0.012;
    }
  );
  holed(mesh, top, topHoles, (spot, x, y) => {
    spot.at.set(x, y, 0);
    spot.x.set(1, 0, 0);
    spot.y.set(0, 1, 0);
    spot.out.set(0, 0, 1);
    spot.color.copy(rind).lerp(light, 0.25 + 0.4 * spots(x * 1.6, y * 1.6));
  });

  // Where the slice was cut out: x = from the middle, y = height
  for (const [turn, way] of [
    [FROM, -1],
    [TO, 1]
  ]) {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const cells: [number, number][][] = [];
    const [across, high] = [22, 10];
    // Its corners are as round as the wheel's edge
    const widest = (y: number) => {
      const inset = Math.max(0, ROUND - Math.min(-y, THICK + y));
      return RADIUS - ROUND + Math.sqrt(Math.max(0, ROUND * ROUND - inset * inset));
    };
    const on = (i: number, j: number): [number, number] => {
      const y = -THICK * (0.5 - 0.5 * Math.cos((Math.PI * j) / high) * 0.35 - 0.65 * (0.5 - j / high));
      return [(widest(y) * i) / across, y];
    };
    for (let i = 0; i < across; i++)
      for (let j = 0; j < high; j++) {
        const four = [on(i, j), on(i + 1, j), on(i + 1, j + 1), on(i, j + 1)];
        cells.push(way > 0 ? four : [four[1], four[0], four[3], four[2]]);
      }
    const holes = scatter(
      random,
      110,
      () => [RADIUS * random(), -THICK * random()],
      [0.009, 0.036],
      ([x, y, r]) => x > r + 0.03 && x + r < RADIUS - 0.018 && y + r < -0.014 && y - r > -THICK + 0.014
    );
    holed(mesh, cells, holes, (spot, x, y) => {
      spot.at.set(x * c, x * s, y);
      spot.x.set(c, s, 0);
      spot.y.set(0, 0, 1);
      spot.out.set(-s * way, c * way, 0);
      // The rind is a thin line around it
      const edge = Math.min(widest(y) - x, -y, THICK + y);
      spot.color.copy(inside).lerp(rind, 0.25 * spots(x * 2, y * 2) + 0.75 * smooth(0.022, 0.004, edge));
    });
  }

  // Underneath
  for (let i = 0; i < 48; i++) {
    const spot = (r: number, t: number) =>
      mesh.corner(
        new THREE.Vector3(r * Math.cos(t), r * Math.sin(t), -THICK),
        new THREE.Vector3(0, 0, -1),
        deep,
        0.9,
        PLAIN.u,
        PLAIN.v
      );
    const [t0, t1] = [FROM + ((TO - FROM) * i) / 48, FROM + ((TO - FROM) * (i + 1)) / 48];
    mesh.add(spot(0, t0), spot(RADIUS - ROUND, t1), spot(RADIUS - ROUND, t0));
  }
  return mesh.build();
}

/** The band on its side that the letters are in: from this height to that (m), and how much of the way around. The rest has large holes. */
const LETTERS: [number, number] = [-0.182, -0.126];
const LETTERS_TO = 0.885;

/** The name and the number, pressed into its side: the light comes from above, so the upper edges are dark and the lower ones bright. */
function drawLetters(canvas: HTMLCanvasElement, font: string) {
  const context = canvas.getContext("2d")!;
  const { width, height } = canvas;
  context.globalCompositeOperation = "source-over";
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  const at = (y: number) => height * (1 - ((y - SIDE_LOW) / (SIDE_TOP - SIDE_LOW)) * 0.9);
  const size = (at(LETTERS[0]) - at(LETTERS[1])) * 1.28;
  const text = (TEAM.name + "  " + TEAM.number + "  ").toUpperCase();
  const sheet = document.createElement("canvas");
  [sheet.width, sheet.height] = [width, height];
  const layer = sheet.getContext("2d")!;
  layer.font = size.toFixed(1) + "px " + font;
  layer.textBaseline = "middle";
  // As often as it fits, spread evenly
  const long = layer.measureText(text).width;
  const room = width * LETTERS_TO - size * 0.3;
  const times = Math.max(1, Math.round(room / long));
  const step = room / times;
  const y = (at(LETTERS[0]) + at(LETTERS[1])) / 2 + size * 0.04;
  const write = (color: string, dy: number) => {
    layer.fillStyle = color;
    for (let i = 0; i < times; i++) layer.fillText(text, size * 0.45 + i * step, y + dy, step);
  };
  const edge = size * 0.055;
  // The bottom of the letters, then the edge that catches the light, then the one that throws a shadow
  for (const [color, dy] of [
    ["#d89a55", 0],
    ["#fff6d8", -edge],
    ["#8a4a14", edge]
  ] as const) {
    layer.globalCompositeOperation = "source-over";
    layer.clearRect(0, 0, width, height);
    write(color, 0);
    if (dy !== 0) {
      layer.globalCompositeOperation = "destination-out";
      write("#000", dy);
    }
    context.drawImage(sheet, 0, 0);
  }
}

/** A drop running down: where, how low its end is, how wide its neck and how large the drop (m). */
type Drip = { x: number; low: number; neck: number; bulb: number };

/** Melted cheese over the edge: how far inside its outline a spot is (m). Less than 0 = there is none. */
function insideMelt(drips: Drip[], x: number, along: number): number {
  // Its two long edges, in waves
  const inner = 0.398 + 0.02 * Math.sin(x * 7.1) + 0.012 * Math.sin(x * 17.3 + 1);
  const brim = RADIUS - ROUND + 0.075 + 0.009 * Math.sin(x * 11.7) + 0.006 * Math.sin(x * 29 + 2);
  let inside = Math.min(along - inner, brim - along);
  if (along > RADIUS - ROUND)
    for (const { x: middle, low, neck, bulb } of drips) {
      const off = Math.abs(x - middle);
      if (off > 0.09) continue;
      // A neck, with a round drop at its end
      const end = low - bulb;
      const drop = bulb - Math.hypot(off, (along - end) * 0.86);
      const drip = along < end ? Math.max(drop, neck + 0.35 * bulb * smooth(0.05, 0, end - along) - off) : drop;
      // They flow together, with a small arch between them
      const soft = 0.026;
      const share = Math.max(0, soft - Math.abs(inside - drip)) / soft;
      inside = Math.max(inside, drip) + (share * share * soft) / 4;
    }
  // It ends a little before the slice
  return Math.min(inside, x - FROM * RADIUS - 0.004, TO * RADIUS - x - 0.004);
}

/** How thick it is there (m), by how far inside its outline that is: rounded at its outline, and the drops are the thickest. */
function thicknessOf(drips: Drip[], x: number, along: number, inside: number): number {
  const t = 1 - Math.min(1, Math.max(0, inside) / 0.017);
  let most = 0.012;
  if (along > RADIUS - ROUND)
    for (const { x: middle, low, bulb } of drips)
      most += 0.007 * smooth(1.5 * bulb, 0.3 * bulb, Math.hypot(x - middle, along - low + bulb));
  return most * Math.sqrt(1 - t * t) + 0.0008;
}

function makeMelt(): THREE.BufferGeometry {
  const mesh = new Mesh3();
  const random = numbers(7);
  const [yellow, light] = [new THREE.Color(YELLOW), new THREE.Color(LIGHT)];
  const from = FROM * RADIUS;
  const long = (TO - FROM) * RADIUS;
  const start = RADIUS - ROUND + (ROUND * Math.PI) / 2;
  const drips: Drip[] = [];
  for (let x = from + 0.045; x < from + long - 0.035; x += 0.06 + 0.075 * random()) {
    const short = random() < 0.38;
    drips.push({
      x,
      low: start + (short ? 0.04 + 0.03 * random() : 0.075 + 0.06 * random()),
      neck: 0.0105 + 0.005 * random(),
      bulb: 0.0165 + 0.0065 * random()
    });
  }
  /** Those that reach this column. */
  let near = drips;
  const inside = (x: number, along: number) => insideMelt(near, x, along);
  /** Where the surface is, `lift` over the wheel, and which way is out of the wheel there. */
  const place = (x: number, along: number, lift: number, at: THREE.Vector3, out: THREE.Vector3) => {
    const flat = RADIUS - ROUND;
    const lean = Math.max(0, Math.min(Math.PI / 2, (along - flat) / ROUND));
    const [c, s, sine, cosine] = [Math.cos(x / RADIUS), Math.sin(x / RADIUS), Math.sin(lean), Math.cos(lean)];
    const r = Math.min(along, flat) + ROUND * sine + lift * sine;
    out.set(sine * c, sine * s, cosine);
    return at.set(r * c, r * s, ROUND * (cosine - 1) - Math.max(0, along - start) + lift * cosine);
  };
  const [at, way, out, dx, dy, spare] = Array.from({ length: 6 }, () => new THREE.Vector3());
  const paint = new THREE.Color();
  const corner = (x: number, along: number): number => {
    const thin = inside(x, along);
    const over = along > RADIUS - ROUND;
    const lift = thicknessOf(near, x, along, thin);
    place(x, along, lift, at, out);
    way.copy(out);
    // On top, away from its outline, it is as flat as the wheel
    if (over || thin < 0.017) {
      const e = 0.002;
      place(x + e, along, thicknessOf(near, x + e, along, inside(x + e, along)), dx, spare).sub(at);
      place(x, along + e, thicknessOf(near, x, along + e, inside(x, along + e)), dy, spare).sub(at);
      way.copy(dx).cross(dy).normalize();
      if (way.dot(out) < 0) way.negate();
      // At its outline it is thin: the way out there is sideways
      if (!Number.isFinite(way.x)) way.copy(out);
      way.addScaledVector(out, 0.45 * smooth(0.006, 0, thin)).normalize();
    }
    paint
      .copy(yellow)
      .lerp(light, 0.25 * smooth(0.012, 0.03, thin))
      .lerp(deep, (over ? 0.6 : 0.25) * smooth(0.011, 0, thin));
    return mesh.corner(at, way, paint, 1, 0, 0);
  };
  const first = 0.36;
  const last = start + 0.185;
  const rows = Math.round((last - first) / CELL);
  const columns = Math.round(long / CELL);
  const [w, h] = [long / columns, (last - first) / rows];
  for (let i = 0; i < columns; i++) {
    const x0 = from + w * i;
    near = drips.filter((drip) => Math.abs(drip.x - x0) < 0.09 + w + 0.01);
    for (let j = 0; j < rows; j++) {
      const y0 = first + h * j;
      // (Most cells are far inside its outline, or far from it)
      const middle = inside(x0 + w / 2, y0 + h / 2);
      if (middle < -0.045) continue;
      const some =
        middle > 0.06 ? [middle] : [0, 0.5, 1].flatMap((s) => [0, 0.5, 1].map((t) => inside(x0 + w * s, y0 + h * t)));
      if (Math.max(...some) < -0.004) continue;
      // Fine at its outline, and where it bends over the edge
      const bends = y0 + h > RADIUS - ROUND && y0 < start;
      const n = bends || Math.min(...some) < 0.017 ? FINER : 1;
      const spots: [number, number, number][] = [];
      for (let t = 0; t <= n; t++)
        for (let s = 0; s <= n; s++) {
          let [x, y] = [x0 + (w * s) / n, y0 + (h * t) / n];
          let v = inside(x, y);
          // Corners near the outline go right on it
          if (n > 1)
            for (let k = 0; k < 2 && Math.abs(v) < 0.0068; k++) {
              const e = 0.001;
              const [gx, gy] = [inside(x + e, y) - inside(x - e, y), inside(x, y + e) - inside(x, y - e)];
              const steep = Math.hypot(gx, gy) / (2 * e);
              if (steep < 0.3) break;
              x -= (v * gx) / (2 * e) / (steep * steep);
              y -= (v * gy) / (2 * e) / (steep * steep);
              v = inside(x, y);
              if (Math.abs(v) < 0.0002) break;
            }
          spots.push([x, y, v]);
        }
      const made: number[] = [];
      for (let t = 0; t < n; t++)
        for (let s = 0; s < n; s++) {
          const p = t * (n + 1) + s;
          for (const three of [
            [p, p + n + 2, p + 1],
            [p, p + n + 1, p + n + 2]
          ])
            if (three.every((k) => spots[k][2] > -0.0012))
              mesh.add(...three.map((k) => (made[k] ??= corner(spots[k][0], spots[k][1]))));
        }
    }
  }
  return mesh.build();
}

/**
 * What throws the wheel's shadow: a plain one, a little smaller. The holes are not as deep as that, so the light gets into them, and the
 * sides that the sun only just touches have no stripes.
 */
function makeCaster(): THREE.Mesh {
  const [less, cut] = [0.026, 0.034];
  const shape = new THREE.Shape();
  const middle = cut / Math.sin(HALF_SLICE);
  shape.moveTo(-Math.cos(SLICE) * middle, -Math.sin(SLICE) * middle);
  const aside = Math.asin(cut / RADIUS);
  for (let i = 0; i <= 40; i++) {
    const turn = FROM + aside + ((TO - FROM - 2 * aside) * i) / 40;
    shape.lineTo((RADIUS - less) * Math.cos(turn), (RADIUS - less) * Math.sin(turn));
  }
  const solid = new THREE.ExtrudeGeometry(shape, { depth: THICK - 2 * less, bevelEnabled: false, curveSegments: 1 });
  const mesh = new THREE.Mesh(
    solid.translate(0, 0, less - THICK),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
  );
  mesh.layers.set(ROUGH);
  mesh.castShadow = true;
  return mesh;
}

/** A crumb: a lump with flat sides where it broke off, and a dent or two. */
function makeCrumb(): THREE.BufferGeometry {
  const lump = new THREE.IcosahedronGeometry(1, 2);
  const position = lump.getAttribute("position");
  const random = numbers(3);
  const cuts = Array.from({ length: 7 }, () => ({
    way: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(),
    at: 0.6 + 0.25 * random()
  }));
  const dents = Array.from({ length: 4 }, () => ({
    at: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize().multiplyScalar(0.86),
    radius: 0.24 + 0.2 * random()
  }));
  const [rind, inside] = [new THREE.Color(RIND), new THREE.Color(INSIDE)];
  const colors: number[] = [];
  const spot = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    spot.fromBufferAttribute(position, i);
    let cut = 0;
    for (const { way, at } of cuts) {
      const over = spot.dot(way) - at;
      if (over > 0) {
        spot.addScaledVector(way, -over * 0.92);
        cut = Math.max(cut, smooth(0, 0.08, over));
      }
    }
    const paint = rind.clone().lerp(inside, 0.8 * cut);
    for (const { at, radius } of dents) {
      const far = spot.distanceTo(at);
      if (far >= radius) continue;
      paint.lerp(deep, 0.6 * smooth(radius, 0.4 * radius, far));
      spot.sub(at).setLength(radius).add(at);
      if (spot.length() > 0.9) spot.setLength(0.62);
    }
    position.setXYZ(i, spot.x, spot.y, spot.z);
    colors.push(...paint.toArray().map((v) => v * 255));
  }
  lump.computeVertexNormals();
  lump.setAttribute("color", new THREE.BufferAttribute(new Uint8Array(colors), 3, true));
  // Its color comes from the plain part of the wheel's picture
  const uv = lump.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.995);
  return lump;
}

export default class MenuStage {
  /** Field frame (z up, meters): the robot stands at 0, 0 on its top, which is at z = 0. */
  readonly group = new THREE.Group();
  private wheel = new THREE.Group();
  private crumbs: THREE.InstancedMesh;
  /** Where each crumb drifts: around the wheel at this angle (rad), this far out and this high (m), how large (m) and how fast. */
  private drift: { turn: number; far: number; high: number; size: number; pace: number; axis: THREE.Vector3 }[] = [];
  private picture: THREE.CanvasTexture;

  constructor(mode: GraphicsMode) {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = mode === "low-power" ? [2048, 128] : [4096, 256];
    drawLetters(canvas, uiFont(10, 700).split("px ")[1]);
    this.picture = new THREE.CanvasTexture(canvas);
    this.picture.colorSpace = THREE.SRGBColorSpace;
    this.picture.anisotropy = 8;
    // The rounder letters, once they are there
    const font = '"Bagel Fat One"';
    void document.fonts.load("40px " + font).then(() => {
      drawLetters(canvas, font);
      this.picture.needsUpdate = true;
    });

    // Light goes a little way into cheese: its shadows are warm
    const cheese =
      mode === "low-power"
        ? new THREE.MeshPhongMaterial({ map: this.picture, vertexColors: true, specular: 0x221a10, emissive: 0x2a1400 })
        : new THREE.MeshStandardMaterial({
            map: this.picture,
            vertexColors: true,
            roughness: 0.58,
            emissive: 0x3a1a02
          });
    const melted =
      mode === "low-power"
        ? new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x99907a, shininess: 60, emissive: 0x321a00 })
        : new THREE.MeshPhysicalMaterial({
            vertexColors: true,
            roughness: 0.34,
            clearcoat: 1,
            clearcoatRoughness: 0.12,
            emissive: 0x4a2602
          });
    for (const mesh of [new THREE.Mesh(makeWheel(), cheese), new THREE.Mesh(makeMelt(), melted)]) {
      mesh.receiveShadow = true;
      this.wheel.add(mesh);
    }
    this.wheel.add(makeCaster());

    const random = numbers(42);
    for (let i = 0; i < CRUMBS; i++) {
      // Not between the camera (-y) and the robot
      const turn = -Math.PI / 2 + 0.95 + (2 * Math.PI - 1.9) * ((i + 0.6 * random()) / CRUMBS);
      const large = i % 5 === 0;
      const far = 0.78 + 0.55 * random();
      this.drift.push({
        turn,
        // The menu is on the left: none behind its words
        far: Math.min(far, 0.8 / Math.max(0.1, -Math.cos(turn))),
        high: -0.34 + 0.75 * random(),
        size: large ? 0.035 + 0.02 * random() : 0.008 + 0.014 * random(),
        pace: 0.1 + 0.2 * random(),
        axis: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize()
      });
    }
    this.crumbs = new THREE.InstancedMesh(makeCrumb(), cheese, CRUMBS);
    this.crumbs.castShadow = this.crumbs.receiveShadow = true;
    this.crumbs.frustumCulled = false;
    this.group.add(this.wheel, this.crumbs);
    this.update(0, 0);
  }

  /** @param seconds The page's clock. @param turn How far the robot has turned (rad): the wheel turns with it, what floats around it doesn't. */
  update(seconds: number, turn: number) {
    this.wheel.rotation.z = turn;
    const place = new THREE.Matrix4();
    const [at, spin, size] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
    this.drift.forEach(({ turn: angle, far, high, size: wide, pace, axis }, i) => {
      const now = seconds * pace;
      const way = angle + 0.09 * Math.sin(now * 0.9 + i);
      at.set(Math.cos(way) * far, Math.sin(way) * far, high + 0.035 * Math.sin(now * 1.7 + 2 * i));
      this.crumbs.setMatrixAt(i, place.compose(at, spin.setFromAxisAngle(axis, now + i), size.setScalar(wide)));
    });
    this.crumbs.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.group.removeFromParent();
    this.crumbs.dispose();
    const materials = new Set<THREE.Material>();
    for (const mesh of [...this.wheel.children, this.crumbs] as THREE.Mesh[]) {
      mesh.geometry.dispose();
      materials.add(mesh.material as THREE.Material);
    }
    materials.forEach((material) => material.dispose());
    this.picture.dispose();
  }
}
