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
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { GraphicsMode } from "../../Preferences";
import { Alliance, BIOBUZZ, HIVE_SHAPE } from "../../physics/GamePresets";
import { NECTAR_RADIUS, POLLEN_RADIUS } from "../../physics/PiecePhysics";
import { IN } from "../../physics/RobotConstants";
import { FLOWER_SITES } from "../../physics/TeleopWorld";
import { STICKER_HEIGHT, STICKER_WIDTH, makeAprilTagPlateCanvas, makeSignCanvas } from "./FtcFieldDetail";

const SIZE = 144 * IN;
const WALL_HEIGHT = 12 * IN;
const RED = 0xe0453c;
const BLUE = 0x3a72e8;
const POLLEN = 0xf9c21c;
const colorOf = (alliance: Alliance) => (alliance === "red" ? RED : BLUE);
/** The tags on the plate under each CELL (FTC SDK): the first of four in a row. */
const FIRST_TAG = { red: { rear: 30, audience: 34 }, blue: { audience: 38, rear: 42 } };
const TAG_PLATE = [17 * IN, 5 * IN] as const;

type Look = { color: number; opacity?: number; shininess?: number; map?: THREE.Texture };

/** Collects boxes and tubes, and makes one mesh for each look: far fewer things for the graphics card to draw. */
class Builder {
  private parts = new Map<Look, THREE.BufferGeometry[]>();

  add(look: Look, geometry: THREE.BufferGeometry) {
    const plain = geometry.index === null ? geometry : geometry.toNonIndexed();
    if (!this.parts.has(look)) this.parts.set(look, []);
    this.parts.get(look)!.push(plain);
  }

  box(look: Look, x: [number, number], y: [number, number], z: [number, number]) {
    const geometry = new THREE.BoxGeometry(x[1] - x[0], y[1] - y[0], z[1] - z[0]);
    this.add(look, geometry.translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2));
  }

  /** A round bar from one point to another. */
  tube(look: Look, from: [number, number, number], to: [number, number, number], radius: number, sides = 12) {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const along = b.clone().sub(a);
    const geometry = new THREE.CylinderGeometry(radius, radius, along.length(), sides);
    geometry.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize())
    );
    const middle = a.add(b).multiplyScalar(0.5);
    this.add(look, geometry.translate(middle.x, middle.y, middle.z));
  }

  build(): THREE.Group {
    const group = new THREE.Group();
    for (const [look, geometries] of this.parts) {
      const clear = look.opacity !== undefined;
      const mesh = new THREE.Mesh(
        mergeGeometries(geometries),
        new THREE.MeshPhongMaterial({
          color: look.color,
          map: look.map ?? null,
          shininess: look.shininess ?? 30,
          specular: 0x333333,
          transparent: clear,
          opacity: look.opacity ?? 1,
          depthWrite: !clear,
          side: clear ? THREE.DoubleSide : THREE.FrontSide
        })
      );
      geometries.forEach((geometry) => geometry.dispose());
      mesh.castShadow = !clear;
      mesh.receiveShadow = !clear;
      // Glass goes on last, over what is behind it
      if (clear) mesh.renderOrder = 1;
      group.add(mesh);
    }
    return group;
  }
}

const METAL: Look = { color: 0xb9bcc6, shininess: 90 };
const DARK: Look = { color: 0x34303d, shininess: 50 };
const WHITE: Look = { color: 0xf3f0f7 };

function canvasTexture(size: [number, number], draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = size;
  draw(canvas.getContext("2d")!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A flat picture. Its normal is +Z and its top is +Y until it is turned. */
function plate(size: readonly [number, number], canvas: HTMLCanvasElement | null): THREE.Mesh {
  const material = new THREE.MeshPhongMaterial({ color: 0xffffff });
  if (canvas !== null) {
    material.map = new THREE.CanvasTexture(canvas);
    material.map.colorSpace = THREE.SRGBColorSpace;
    material.map.anisotropy = 8;
  }
  return new THREE.Mesh(new THREE.PlaneGeometry(...size), material);
}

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

function addHiveFrame(b: Builder, field: THREE.Group) {
  const { frame, pivotHeight, pivotX } = HIVE_SHAPE;
  const x = (frame.barIn + frame.barOut) / 2;
  const leg = frame.legHalfThickness;
  for (const side of [-1, 1]) {
    const bar: [number, number] = side < 0 ? [-frame.barOut, -frame.barIn] : [frame.barIn, frame.barOut];
    b.box(METAL, bar, [-frame.footY, frame.footY], [0, frame.barHeight]);
    for (const end of [-1, 1])
      b.tube(METAL, [side * x, end * frame.footY, frame.barHeight / 2], [side * x, 0, frame.apexZ], leg);
    b.tube(DARK, [side * x - side * leg, 0, frame.apexZ], [side * x + side * leg * 1.6, 0, frame.apexZ], leg * 2.2, 20);
    // What the bar hangs from
    b.tube(METAL, [side * pivotX, 0, pivotHeight], [side * pivotX, 0, frame.apexZ], leg * 0.7);
  }
  b.tube(METAL, [-x, 0, frame.apexZ], [x, 0, frame.apexZ], leg);
  b.tube(DARK, [-pivotX - 0.09, 0, pivotHeight], [-pivotX + 0.09, 0, pivotHeight], leg * 1.3, 16);
  b.tube(DARK, [pivotX - 0.09, 0, pivotHeight], [pivotX + 0.09, 0, pivotHeight], leg * 1.3, 16);

  // The name, on both ends of the frame
  const width = 21 * IN;
  const canvas = makeSignCanvas(1400);
  for (const side of [-1, 1]) {
    const sign = plate([width, (width * STICKER_HEIGHT) / STICKER_WIDTH], canvas);
    sign.rotation.set(Math.PI / 2, (side * Math.PI) / 2, 0);
    sign.position.set(side * (frame.barOut + 0.2 * IN), 0, 19 * IN);
    field.add(sign);
    // Its plain back, seen from inside the frame
    const back = new THREE.Mesh(sign.geometry, new THREE.MeshPhongMaterial({ color: 0x3a3320 }));
    back.rotation.set(Math.PI / 2, (-side * Math.PI) / 2, 0);
    back.position.copy(sign.position);
    back.position.x -= side * 0.004;
    field.add(back);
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
    new THREE.MeshPhongMaterial({ color: 0x888888, side: THREE.DoubleSide })
  );
  floor.name = "carpet";
  floor.receiveShadow = true;
  field.add(floor);

  const b = new Builder();
  addWalls(b);
  addTape(b);
  addHiveFrame(b, field);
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
  field.add(b.build());
  return field;
}

// -------------------------------------------------------------------------------------------- The HIVE bars

/** Honeycomb lines on clear plastic, in whatever color the plastic is. */
function honeycomb(): THREE.Texture {
  const r = 32;
  const w = r * Math.sqrt(3);
  const texture = canvasTexture([Math.round(w * 2), r * 6], (ctx) => {
    ctx.scale(Math.round(w * 2) / (w * 2), 1);
    ctx.fillStyle = "#b9b9b9";
    ctx.fillRect(0, 0, w * 2, r * 6);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 6;
    for (let row = -1; row < 5; row++) {
      for (let col = -1; col < 3; col++) {
        const cx = col * w + (row % 2 === 0 ? 0 : w / 2);
        const cy = row * r * 1.5;
        ctx.beginPath();
        for (let k = 0; k <= 6; k++) {
          const a = Math.PI / 6 + (k * Math.PI) / 3;
          ctx.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
        }
        ctx.stroke();
      }
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** Lays the honeycomb over a geometry at one size, whichever way each face points (meters per repeat). */
function coverWith(geometry: THREE.BufferGeometry, repeat: number): THREE.BufferGeometry {
  const flat = geometry.index === null ? geometry : geometry.toNonIndexed();
  const position = flat.getAttribute("position");
  const normal = flat.getAttribute("normal");
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const [nx, ny, nz] = [normal.getX(i), normal.getY(i), normal.getZ(i)].map(Math.abs);
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const [u, v] = nx >= ny && nx >= nz ? [y, z] : ny >= nz ? [x, z] : [x, y];
    uv[i * 2] = u / repeat;
    uv[i * 2 + 1] = v / (repeat * Math.sqrt(3));
  }
  flat.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return flat;
}

/** One HIVE: the bar with a CELL at each end, level, its pivot at the origin. */
export function makeHiveBar(alliance: Alliance): THREE.Group {
  const { near, mouth, halfWidth: w, floor, ridge, ridgeHalfWidth: rh, wallTop, thickness: t, rods } = HIVE_SHAPE;
  const b = new Builder();
  const color = colorOf(alliance);
  const solid: Look = { color, shininess: 60 };
  const glass: Look = { color, opacity: 0.42, shininess: 130, map: honeycomb() };
  b.box(DARK, [-1.1 * IN, 1.1 * IN], [-near, near], [floor - 1.2 * IN, floor - t]);
  b.box(solid, [-w, w], [-near, near], [floor - t, floor]);
  // The upright the bar hangs from
  b.box(DARK, [-0.8 * IN, 0.8 * IN], [-1.1 * IN, 1.1 * IN], [floor, 0.6 * IN]);

  const tray = (side: 1 | -1) => {
    const along: [number, number] = side > 0 ? [near, mouth] : [-mouth, -near];
    const slab = (points: [number, number][], y: [number, number]) => {
      const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, z)));
      // Extruded along +Z: stand it up so that is along the bar
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: y[1] - y[0], bevelEnabled: false });
      return geometry.rotateX(Math.PI / 2).translate(0, y[1], 0);
    };
    b.box(solid, [-w - t, w + t], along, [floor - t, floor]);
    for (const s of [-1, 1]) {
      const wall = new THREE.BoxGeometry(t, mouth - near, wallTop - floor);
      b.add(glass, coverWith(wall.translate(s * (w + t / 2), (along[0] + along[1]) / 2, (floor + wallTop) / 2), 0.075));
      const roof = slab(
        [
          [s * rh, ridge],
          [s * w, wallTop],
          [s * w, wallTop + t],
          [s * rh, ridge + t]
        ],
        along
      );
      b.add(glass, coverWith(roof, 0.075));
      // The mouth's edges, so you can see what you are aiming for
      const edge = side * mouth;
      const r = 0.28 * IN;
      b.tube(solid, [s * (w + t / 2), edge, floor], [s * (w + t / 2), edge, wallTop], r, 10);
      b.tube(solid, [s * (w + t / 2), edge, wallTop], [s * rh, edge, ridge + t / 2], r, 10);
      b.tube(METAL, [s * rods.x, along[0], rods.z], [s * rods.x, along[1], rods.z], rods.radius, 8);
    }
    b.tube(solid, [-w - t, side * mouth, floor - t / 2], [w + t, side * mouth, floor - t / 2], 0.28 * IN, 10);
    const end = slab(
      [
        [-w, floor],
        [w, floor],
        [w, wallTop],
        [rh, ridge],
        [-rh, ridge],
        [-w, wallTop]
      ],
      side > 0 ? [near - t, near] : [-near, -near + t]
    );
    b.add(solid, end);
    // The white plate under the tray that carries the AprilTags
    const middle = side * (near + (mouth - near) * 0.5);
    const [length, height] = TAG_PLATE;
    const bottom = floor - t - 0.35 * IN;
    b.box(WHITE, [-length / 2, length / 2], [middle - height / 2, middle + height / 2], [bottom, floor - t]);
  };
  tray(1);
  tray(-1);
  const bar = b.build();

  for (const side of [1, -1]) {
    const first = FIRST_TAG[alliance][side > 0 ? "rear" : "audience"];
    void makeAprilTagPlateCanvas(first, 40).then((canvas) => {
      if (canvas === null) return;
      const tags = plate(TAG_PLATE, canvas);
      // Facing down, its top toward the CELL's mouth: upright for someone standing in front of that CELL
      if (side > 0) tags.rotation.y = Math.PI;
      else tags.rotation.x = Math.PI;
      tags.position.set(0, side * (near + (mouth - near) * 0.5), floor - t - 0.37 * IN);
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
export function makeBiobuzzPieces(): Record<string, THREE.Mesh> {
  const ball = (radius: number, map: THREE.Texture) => {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 28, 18),
      new THREE.MeshPhongMaterial({ map, shininess: 45, specular: 0x444444 })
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
