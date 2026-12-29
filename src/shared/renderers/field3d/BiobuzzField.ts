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
import { Builder, Look, METAL, canvasTexture, makeLook, plate } from "./Builder";
import { addHiveFrame, makeBareHive } from "./DrawnHive";
import {
  STICKER_HEIGHT,
  STICKER_TOP_WIDTH,
  STICKER_WIDTH,
  makeAprilTagPlateCanvas,
  makeSignCanvas
} from "./FtcFieldDetail";

const SIZE = 144 * IN;
const WALL_HEIGHT = 12 * IN;
const RED = 0xe0453c;
const BLUE = 0x3a72e8;
const POLLEN = 0xf9c21c;
const colorOf = (alliance: Alliance) => (alliance === "red" ? RED : BLUE);

// -------------------------------------------------------------------------------------------- What stands still

function addWalls(b: Builder) {
  const half = SIZE / 2;
  const rail = 0.6 * IN;
  const thin = 0.12 * IN;
  const clear: Look = { color: 0xffffff, opacity: 0.16, shininess: 120 };
  const red: Look = { color: RED, opacity: 0.55, shininess: 120 };
  const blue: Look = { color: BLUE, opacity: 0.55, shininess: 120 };
  for (const side of [-1, 1]) {
    const at = (v: number): [number, number] => (side < 0 ? [-half - v, -half] : [half, half + v]);
    // Clear in front of the audience and across from it, colored at the alliances' ends
    b.box(clear, [-half, half], at(thin), [0, WALL_HEIGHT]);
    b.box(side < 0 ? red : blue, at(thin), [-half, half], [0, WALL_HEIGHT]);
    for (const z of [0, WALL_HEIGHT - rail] as const) {
      b.box(METAL, [-half - rail, half + rail], at(rail), [z, z + rail]);
      b.box(METAL, at(rail), [-half, half], [z, z + rail]);
    }
    for (let i = 0; i <= 3; i++) {
      const p = -half + (i * SIZE) / 3;
      const post: [number, number] = [p - rail / 2, p + rail / 2];
      b.box(METAL, post, at(rail), [0, WALL_HEIGHT]);
      b.box(METAL, at(rail), post, [0, WALL_HEIGHT]);
    }
  }
}

function addTape(b: Builder) {
  const z: [number, number] = [0.0004, 0.0016];
  const wide = 1 * IN;
  for (const alliance of ["red", "blue"] as const) {
    const tape: Look = { color: colorOf(alliance), shininess: 8 };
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

function addFlowers(b: Builder) {
  const petals: Look[] = [
    { color: 0xff9ec7, shininess: 20 },
    { color: 0xffffff, shininess: 20 },
    { color: 0xffb45e, shininess: 20 },
    { color: 0xc9a6ff, shininess: 20 }
  ];
  const stem: Look = { color: 0x4fa84a, shininess: 25 };
  const glass: Look = { color: 0xffffff, opacity: 0.2, shininess: 140 };
  const heart: Look = { color: 0x6b4a22 };
  const feet = BIOBUZZ.obstacles.filter((o) => o.id.startsWith("flower-"));
  const tube = POLLEN_RADIUS * 1.12;
  const top = 14 * IN;
  FLOWER_SITES.forEach((site, i) => {
    const foot = feet.find((f) => site.x >= f.minX && site.x <= f.maxX && site.y >= f.minY && site.y <= f.maxY)!;
    b.box(stem, [foot.minX, foot.maxX], [foot.minY, foot.maxY], [0, 0.35 * IN]);
    // Three posts hold up the tube, open at the bottom toward the field: that is where a ball comes out
    const facing = Math.atan2(site.outward[1], site.outward[0]);
    for (const turn of [1.15, Math.PI, -1.15]) {
      const px = site.x + Math.cos(facing + turn) * tube * 1.12;
      const py = site.y + Math.sin(facing + turn) * tube * 1.12;
      b.tube(stem, [px, py, 0], [px, py, top], 0.2 * IN, 8);
    }
    const wall = new THREE.CylinderGeometry(tube, tube, top - 3.6 * IN, 28, 1, true).rotateX(Math.PI / 2);
    b.add(glass, wall.translate(site.x, site.y, (top + 3.6 * IN) / 2));
    // The blossom around the tube's mouth
    b.add(heart, new THREE.TorusGeometry(tube * 1.12, 0.32 * IN, 10, 32).translate(site.x, site.y, top));
    for (let k = 0; k < 8; k++) {
      const petal = new THREE.SphereGeometry(1, 14, 10)
        .scale(1.35 * IN, 0.78 * IN, 0.18 * IN)
        .rotateY(-0.5)
        .translate(tube + 1.35 * IN, 0, 0.62 * IN)
        .rotateZ((k * Math.PI) / 4);
      b.add(petals[i], petal.translate(site.x, site.y, top));
    }
  });
}

/** Everything that doesn't move. `mode` decides who draws the tiles: FieldLook does it, except in low power. */
export function makeBiobuzzField(mode: GraphicsMode): THREE.Object3D {
  const field = new THREE.Group();
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(SIZE, SIZE),
    mode === "cinematic"
      ? new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, roughness: 0.93 })
      : new THREE.MeshPhongMaterial({ color: 0x888888, side: THREE.DoubleSide })
  );
  if (mode === "cinematic") {
    // The tile texture is laid over the gray that FIRST's model has in its corners (FtcFieldDetail)
    const gray = new Float32Array(floor.geometry.getAttribute("position").count * 3).fill(0.3);
    floor.geometry.setAttribute("color", new THREE.BufferAttribute(gray, 3));
  }
  floor.name = "carpet";
  floor.receiveShadow = true;
  field.add(floor);

  const b = new Builder();
  addWalls(b);
  addTape(b);
  addHiveFrame(b);
  addSigns(field, mode);
  addFlowers(b);
  if (mode === "low-power") {
    const seam: Look = { color: 0x6e6e6e, shininess: 0 };
    for (let i = 1; i < 6; i++) {
      const at = -SIZE / 2 + (i * SIZE) / 6;
      const line: [number, number] = [at - 0.003, at + 0.003];
      b.box(seam, line, [-SIZE / 2, SIZE / 2], [0, 0.0003]);
      b.box(seam, [-SIZE / 2, SIZE / 2], line, [0, 0.0003]);
    }
  }
  field.add(b.build(mode));
  return field;
}

// -------------------------------------------------------------------------------------------- The HIVE bars

/** A HIVE with its AprilTags. */
export function makeHiveBar(alliance: Alliance, mode: GraphicsMode): THREE.Group {
  const bar = makeBareHive(colorOf(alliance), mode);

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
export function makeBiobuzzPieces(mode: GraphicsMode): Record<string, THREE.Mesh> {
  const ball = (radius: number, map: THREE.Texture) => {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 28, 18),
      makeLook({ color: 0xffffff, map, shininess: 45, rough: 0.42 }, mode)
    );
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  };
  const css = (color: number) => "#" + color.toString(16).padStart(6, "0");
  return {
    Pollen: ball(POLLEN_RADIUS, ballTexture(css(POLLEN), "#a86f00", 26, 13)),
    "Nectar (Red)": ball(NECTAR_RADIUS, ballTexture(css(RED), "#7d140f", 32, 10)),
    "Nectar (Blue)": ball(NECTAR_RADIUS, ballTexture(css(BLUE), "#12337f", 32, 10))
  };
}
