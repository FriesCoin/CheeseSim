// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The BIOBUZZ field drawn in code, for computers without FIRST's field model (which may not be passed on). Everything that
 * balls and robots can hit is built from the numbers the physics uses (GamePresets, TeleopWorld), so it looks where it is.
 *
 * Field frame, as in GamePresets: +X toward the blue wall, +Y away from the audience, +Z up, meters. A HIVE bar has its own:
 * the pivot is the origin, X across the bar, Y along it.
 */

import * as THREE from "three";
import type { GraphicsMode } from "../../Preferences";
import { Alliance, BIOBUZZ, HIVE_SHAPE, HIVE_TAGS } from "../../physics/GamePresets";
import { NECTAR_RADIUS, POLLEN_RADIUS } from "../../physics/PiecePhysics";
import { IN } from "../../physics/RobotConstants";
import { FLOWER_SITES } from "../../physics/TeleopWorld";
import { Builder, Look, canvasTexture, makeLook, plate } from "./Builder";
import { addHiveFrame, makeBareHive } from "./DrawnHive";
import {
  STICKER_HEIGHT,
  STICKER_TOP_WIDTH,
  STICKER_WIDTH,
  makeAprilTagPlateCanvas,
  makeSignCanvas
} from "./FtcFieldDetail";
import { GROUND_Z } from "./world/layout";

const SIZE = 144 * IN;
const WALL_HEIGHT = 12 * IN;
const RED = 0xe0453c;
const BLUE = 0x3a72e8;
/** Tape and the HIVEs' ribs are deeper than the balls. */
const DEEP = { red: 0xd00c0e, blue: 0x1519d8 };
const POLLEN = 0xf0cf18;

// -------------------------------------------------------------------------------------------- What stands still

function addWalls(b: Builder) {
  const half = SIZE / 2;
  const rail = 1.0 * IN;
  const thin = 0.12 * IN;
  const clear: Look = { color: 0xffffff, opacity: 0.16 };
  const black: Look = { color: 0x17171b, rough: 0.55 };
  const plates: Look = { color: 0xd5d7db, metal: 1, rough: 0.34 };
  const heights: [number, number][] = [
    [-0.02, 0.8 * IN],
    [WALL_HEIGHT - rail, WALL_HEIGHT]
  ];
  for (const side of [-1, 1]) {
    const at = (from: number, to: number): [number, number] =>
      side < 0 ? [-half - to, -half - from] : [half + from, half + to];
    b.box(clear, [-half, half], at(0, thin), [0, WALL_HEIGHT]);
    b.box(clear, at(0, thin), [-half, half], [0, WALL_HEIGHT]);
    for (const z of heights) {
      b.box(black, [-half - rail, half + rail], at(0, rail), z);
      b.box(black, at(0, rail), [-half, half], z);
      // Plates where the panels meet
      for (const p of [-SIZE / 6, SIZE / 6]) {
        const long: [number, number] = [p - 5 * IN, p + 5 * IN];
        const high: [number, number] = [z[1] - 0.72 * IN, z[1] + 0.05 * IN];
        b.box(plates, long, at(0.3 * IN, rail + 0.06 * IN), high);
        b.box(plates, at(0.3 * IN, rail + 0.06 * IN), long, high);
      }
    }
    for (const end of [-1, 1]) {
      const corner: [number, number] = end < 0 ? [-half - rail * 0.6, -half] : [half, half + rail * 0.6];
      b.box(black, corner, at(0, rail * 0.6), [0, WALL_HEIGHT]);
    }
  }
}

/** Beside the field: where each alliance stands, and the tray at its wall. */
function addStations(b: Builder) {
  const half = SIZE / 2;
  const [near, far, wide] = [half + 1.3 * IN, half + 54 * IN, 46.7 * IN];
  const z: [number, number] = [GROUND_Z + 0.003, GROUND_Z + 0.005];
  const tray: Look = { color: 0x515157, rough: 0.62 };
  for (const [side, alliance] of [
    [-1, "red"],
    [1, "blue"]
  ] as const) {
    const tape: Look = { color: DEEP[alliance] };
    const x = (from: number, to: number): [number, number] => (side < 0 ? [-to, -from] : [from, to]);
    b.box(tape, x(far - 1 * IN, far), [-wide, wide], z);
    for (const y of [-wide, wide - 1 * IN]) b.box(tape, x(near, far), [y, y + 1 * IN], z);
    // Open on top
    const [from, to, across, high] = [half + 1.2 * IN, half + 9.4 * IN, 8 * IN, 2.7 * IN];
    b.box(tray, x(from, to), [-across, across], [GROUND_Z, 0]);
    for (const [p, q] of [
      [from, from + 0.3 * IN],
      [to - 0.3 * IN, to]
    ])
      b.box(tray, x(p, q), [-across, across], [GROUND_Z, high]);
    for (const y of [-across, across - 0.3 * IN]) b.box(tray, x(from, to), [y, y + 0.3 * IN], [GROUND_Z, high]);
  }
}

function addTape(b: Builder) {
  const z: [number, number] = [0.0004, 0.0016];
  const wide = 1 * IN;
  for (const alliance of ["red", "blue"] as const) {
    const tape: Look = { color: DEEP[alliance] };
    const { minX, maxX, minY, maxY } = BIOBUZZ.zones.loading[alliance];
    b.box(tape, [minX, maxX], [minY, minY + wide], z);
    b.box(tape, [minX, maxX], [maxY - wide, maxY], z);
    b.box(tape, alliance === "red" ? [maxX - wide, maxX] : [minX, minX + wide], [minY, maxY], z);
    const garden = BIOBUZZ.zones.garden[alliance];
    b.box(tape, [garden.minX, garden.maxX], [garden.minY, garden.maxY], z);
  }
}

/** The two signs under the crossbar, leaning out at the bottom. */
function addSigns(field: THREE.Group, mode: GraphicsMode) {
  const { upper, lower } = HIVE_SHAPE.frame.sign;
  const lean = Math.atan2(lower[0] - upper[0], upper[1] - lower[1]);
  const canvas = makeSignCanvas(1400);
  for (const side of [-1, 1]) {
    const sign = plate([STICKER_WIDTH, STICKER_HEIGHT], canvas, mode);
    // Narrower on top
    const [at, uv] = [sign.geometry.getAttribute("position"), sign.geometry.getAttribute("uv")];
    for (const corner of [0, 1]) {
      at.setX(corner, (at.getX(corner) * STICKER_TOP_WIDTH) / STICKER_WIDTH);
      uv.setX(corner, 0.5 + ((uv.getX(corner) - 0.5) * STICKER_TOP_WIDTH) / STICKER_WIDTH);
    }
    const holder = new THREE.Group().add(sign);
    sign.rotation.x = Math.PI / 2 - lean;
    // The plain back, seen from under the HIVEs
    const back = new THREE.Mesh(sign.geometry, makeLook({ color: 0x3a3320 }, mode));
    back.rotation.set(sign.rotation.x - Math.PI, 0, 0);
    back.position.y = 0.004;
    holder.add(back);
    holder.position.set(0, (side * (upper[0] + lower[0])) / 2, (upper[1] + lower[1]) / 2);
    if (side > 0) holder.rotation.z = Math.PI;
    field.add(holder);
  }
}

/** A plate with its corners cut off and a round hole, lying flat. */
function holed(wide: number, deep: number, cut: number, hole: number, thick: number): THREE.BufferGeometry {
  const [x, y] = [wide / 2, deep / 2];
  const outline = [
    [x - cut, y],
    [-x + cut, y],
    [-x, y - cut],
    [-x, -y + cut],
    [-x + cut, -y],
    [x - cut, -y],
    [x, -y + cut],
    [x, y - cut]
  ].map(([px, py]) => new THREE.Vector2(px, py));
  const shape = new THREE.Shape(outline);
  shape.holes.push(new THREE.Path().absarc(0, 0, hole, 0, 2 * Math.PI, true));
  return new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 14 });
}

/** Four green tubes around a stack of balls: a black foot and collar, and an orange ring on top that the balls go in through. */
function addFlowers(b: Builder) {
  const stem: Look = { color: 0x3f8f2f, rough: 0.42 };
  const black: Look = { color: 0x222126, rough: 0.6 };
  const orange: Look = { color: 0xec922e, rough: 0.55 };
  const purple: Look = { color: 0x5a2a88, rough: 0.5 };
  const steel: Look = { color: 0xdfe2e6, metal: 1, rough: 0.3 };
  const feet = BIOBUZZ.obstacles.filter((o) => o.id.startsWith("flower-"));
  const [tube, apart, low, top] = [0.657 * IN, 1.98 * IN, 3.9 * IN, 20.4 * IN];
  for (const site of FLOWER_SITES) {
    const foot = feet.find((f) => site.x >= f.minX && site.x <= f.maxX && site.y >= f.minY && site.y <= f.maxY)!;
    // Its own frame: y toward the field, x along the wall
    const turn = Math.atan2(site.outward[1], site.outward[0]) - Math.PI / 2;
    const put = (look: Look, geometry: THREE.BufferGeometry, z: number) =>
      b.add(look, geometry.rotateZ(turn).translate(site.x, site.y, z));
    const [alongX, alongY] = [foot.maxX - foot.minX, foot.maxY - foot.minY];
    const [wide, deep] = [Math.max(alongX, alongY), Math.min(alongX, alongY)];
    put(black, holed(wide, deep, 1.5 * IN, 1.62 * IN, 0.32 * IN), 0.0);
    // The collar, and the ring
    put(black, holed(5.3 * IN, 5.3 * IN, 0.9 * IN, 1.85 * IN, 0.3 * IN), low);
    put(orange, holed(5.5 * IN, 5.5 * IN, 0.9 * IN, 1.95 * IN, 0.34 * IN), top - 0.34 * IN);
    for (const x of [-1, 1])
      for (const y of [-1, 1]) {
        const at = (radius: number, long: number, sides = 16) =>
          new THREE.CylinderGeometry(radius, radius, long, sides, 1)
            .rotateX(Math.PI / 2)
            .translate(x * apart, y * apart, long / 2);
        put(stem, at(tube, top - low - 0.1 * IN), low);
        put(black, at(tube * 1.22, 0.95 * IN), low);
        put(orange, at(tube * 1.24, 1.0 * IN), top - 1.05 * IN);
        // What holds it up, on the side of the wall
        if (y < 0) put(steel, at(0.4 * IN, low - 0.2 * IN, 10), 0.2 * IN);
      }
    // An arch over the back edge
    const [post, rise] = [2.1 * IN, 1.25 * IN];
    for (const x of [-1, 1])
      put(
        steel,
        new THREE.CylinderGeometry(0.2 * IN, 0.2 * IN, rise, 10).rotateX(Math.PI / 2).translate(x * post, -2.0 * IN, 0),
        top + rise / 2
      );
    for (let i = 0; i < 6; i++) {
      const [a, c] = [i, i + 1].map((k) => {
        const s = (k / 6) * 2 - 1;
        return new THREE.Vector3(s * post * 1.1, (-2.0 - 0.75 * (1 - s * s)) * IN, 0);
      });
      const long = a.distanceTo(c);
      const piece = new THREE.BoxGeometry(long + 0.05 * IN, 0.34 * IN, 0.32 * IN);
      piece.rotateZ(Math.atan2(c.y - a.y, c.x - a.x)).translate((a.x + c.x) / 2, (a.y + c.y) / 2, 0);
      put(purple, piece, top + rise);
    }
    // The clamp on the wall's rail
    put(black, new THREE.BoxGeometry(6.4 * IN, 1.5 * IN, 0.5 * IN).translate(0, -2.75 * IN, 0), WALL_HEIGHT - 0.1 * IN);
  }
}

/** Everything that doesn't move. The floor ("carpet") gets its tiles later (look/Tiles.ts). */
export function makeBiobuzzField(mode: GraphicsMode): THREE.Object3D {
  const field = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE));
  floor.name = "carpet";
  field.add(floor);

  const b = new Builder();
  addWalls(b);
  addStations(b);
  addTape(b);
  addHiveFrame(b);
  addSigns(field, mode);
  addFlowers(b);
  field.add(b.build(mode));
  return field;
}

// -------------------------------------------------------------------------------------------- The HIVE bars

/** A HIVE with its AprilTags. */
export function makeHiveBar(alliance: Alliance, mode: GraphicsMode): THREE.Group {
  const bar = makeBareHive(DEEP[alliance], mode);

  for (const side of [1, -1]) {
    const first = HIVE_TAGS.first[alliance][side > 0 ? "rear" : "audience"];
    void makeAprilTagPlateCanvas(first, 40).then((canvas) => {
      if (canvas === null) return;
      const tags = plate(HIVE_TAGS.plate, canvas, mode);
      // Facing down, its top toward the CELL's mouth: upright for someone standing in front of that CELL
      if (side > 0) tags.rotation.y = Math.PI;
      else tags.rotation.x = Math.PI;
      tags.position.set(0, side * HIVE_TAGS.along, HIVE_TAGS.face - 0.02 * IN);
      bar.add(tags);
    });
  }

  return bar;
}

// -------------------------------------------------------------------------------------------- Balls

/** Holes spread evenly over a ball, as on a practice ball: they make its rolling visible. */
function ballTexture(color: string, hole: string, holes: number, size: number): THREE.Texture {
  const [width, height] = [512, 256];
  return canvasTexture([width, height], (ctx) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = hole;
    for (let i = 0; i < holes; i++) {
      // Fibonacci sphere, drawn as circles on the map (stretched sideways toward the poles)
      const z = 1 - (2 * (i + 0.5)) / holes;
      const latitude = Math.acos(z);
      const x = ((((i * 0.618034) % 1) + 1) % 1) * width;
      const y = (latitude / Math.PI) * height;
      const stretch = Math.min(8, 1 / Math.max(0.12, Math.sin(latitude)));
      for (const wrap of [-width, 0, width]) {
        ctx.beginPath();
        ctx.ellipse(x + wrap, y, size * stretch, size, 0, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  });
}

/** The game's balls, by the names simField.ts asks for. */
export function makeBiobuzzPieces(mode: GraphicsMode): Record<string, THREE.Mesh[]> {
  const ball = (radius: number, map: THREE.Texture) => {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 28, 18),
      makeLook({ color: 0xffffff, map, rough: 0.4 }, mode)
    );
    mesh.castShadow = mesh.receiveShadow = true;
    return [mesh];
  };
  const css = (color: number) => "#" + color.toString(16).padStart(6, "0");
  return {
    Pollen: ball(POLLEN_RADIUS, ballTexture(css(POLLEN), "#5d4a06", 26, 12)),
    "Nectar (Red)": ball(NECTAR_RADIUS, ballTexture(css(RED), "#7d140f", 32, 10)),
    "Nectar (Blue)": ball(NECTAR_RADIUS, ballTexture(css(BLUE), "#12337f", 32, 10))
  };
}
