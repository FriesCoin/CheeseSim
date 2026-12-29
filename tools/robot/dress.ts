// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Gives the team robot's CAD its looks. An export has nothing but plain colors in it: no carbon fiber, no pictures, one color for a whole wheel.
 *
 *   npm run dress:robot -- <folder with the export> [<folder to write>]
 *
 * The export: model.glb (the frame), model_0.glb (the turret), model_1.glb (the pollinator arm), model_2.glb to model_5.glb (the wheels).
 * What comes out has the same parts in the robot's own frame (x ahead, y left, z up), the turret facing ahead, and two more: the hood
 * (model_6.glb), so that it can tilt, and the disc (model_7.glb), so that it can turn. Details too small to see are gone, and so is
 * what nobody can see from anywhere: screws in their holes, the insides of motors. That was half of the triangles.
 *
 * What something is made of is in the name of its material, for the app to read (OptimizeGeometries.ts): "Carbon fiber", "Metal",
 * anything else is plastic, and clear plastic is see-through. A material with a picture keeps it. The pictures are next to this file:
 * logo.png and disc.png (drawn in the .svg files), and stickers.png, cut out of a picture of the team's own CAD.
 */

import fs from "fs";
import path from "path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { writeGlb } from "../../src/main/electron/glbSplit";
import { closeUp } from "../../src/shared/renderers/field3d/OptimizeGeometries";
import thinOut from "../../src/shared/renderers/field3d/thinOut";
import onlySeen, { THOROUGH } from "../../src/shared/renderers/field3d/workers/onlySeen";

const [from, to = "bundledAssets/Robot_HT-BIOBUZZ"] = process.argv.slice(2);
const HERE = "tools/robot";
/**
 * Nothing smaller than this is kept (m). The app's best quality draws less than that. What sits deep in the intake loses more: it had
 * eight times as many triangles as all the rest.
 */
const detailOf = ({ name, color }: Piece) =>
  /Gecko|Omni|Roller|Core|Hub$|Beam|Bearing|Pulley|Spacer|Shim|Standoff|Shaft|Pinion|Rod/.test(name) ||
  color === "77,77,77"
    ? 0.0014
    : 0.0007;

/** `opacity` = see-through that much. Where a picture has nothing on it, nothing is drawn. */
type Look = { material: string; color: number; picture?: string; opacity?: number };
const plastic = (color: number): Look => ({ material: "Plastic", color });
const metal = (color: number): Look => ({ material: "Metal", color });
const CARBON: Look = { material: "Carbon fiber", color: 0x1b1b1e };
const GOLD = metal(0xf2c230);
const RUBBER = plastic(0x55555b);
const LOGO: Look = { material: "Logo", color: 0xffffff, picture: "logo.png" };
const DISC: Look = { material: "Disc", color: 0xffffff, picture: "disc.png" };
const DIGITS = plastic(0xe6e6e6);
const SIGN_PLATE = plastic(0x17181a);
const CLEAR: Look = { material: "Polycarbonate", color: 0xe6ecee, opacity: 0.2 };
const STICKERS: Look = { material: "Stickers", color: 0xffffff, picture: "stickers.png" };
/** What stickers.png covers of the clear sheet at the back (m, robot frame): left and right (y), top and bottom (z). */
const STICKERS_AT = { left: 0.174, right: -0.104, top: 0.092, bottom: 0.022 };

/** What the parts are made of, by their color in the export and sometimes their name. The first that fits counts; the rest is plastic. */
const LOOKS: [color: string, name: RegExp, look: Look][] = [
  ["", /^Sign Top/, plastic(0xc4120d)],
  ["", /^CF Rod/, CARBON],
  ["204,204,204", /^Part 33/, CLEAR],
  ["0,0,0", /./, CARBON],
  ["54,255,51|118,255,52", /./, plastic(0x30de2d)],
  ["245,213,120", /./, metal(0xe6bd62)],
  ["184,192,212", /./, metal(0xb9c1d4)],
  ["127,127,127", /./, metal(0x8a8b8f)],
  // Standoffs and shims show through the plates' holes, where the bolts are missing: darker
  ["229,229,229", /./, metal(0x86888d)],
  ["197,197,197|204,204,204", /./, metal(0xd4d6da)],
  ["15[0-9],.*|16[0-9],.*|17[0-9],.*", /./, metal(0xb4b7bd)]
];

/** A piece of the robot in its own frame. */
type Piece = { name: string; color: string; geometry: THREE.BufferGeometry };

async function readPieces(file: string, turnDeg: number): Promise<Piece[]> {
  const data = fs.readFileSync(path.join(from, file));
  const bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  const { scene } = await new GLTFLoader().parseAsync(bytes, "");
  scene.rotation.z = (turnDeg * Math.PI) / 180;
  scene.updateMatrixWorld(true);
  const pieces: Piece[] = [];
  scene.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const geometry = new THREE.BufferGeometry();
    for (const name of ["position", "normal"]) geometry.setAttribute(name, mesh.geometry.getAttribute(name).clone());
    geometry.setIndex(mesh.geometry.getIndex());
    const rgb = (mesh.material as THREE.MeshStandardMaterial).color.clone().convertLinearToSRGB().toArray();
    pieces.push({
      name: String(mesh.userData.name ?? mesh.name).trim(),
      color: rgb.map((v) => Math.round(v * 255)).join(),
      geometry: geometry.applyMatrix4(mesh.matrixWorld).toNonIndexed()
    });
  });
  return pieces;
}

const boxOf = (geometry: THREE.BufferGeometry) =>
  new THREE.Box3().setFromBufferAttribute(geometry.getAttribute("position") as THREE.BufferAttribute);

/** Two geometries: the triangles that pass, and the rest. */
function split(geometry: THREE.BufferGeometry, pass: (triangle: number, corners: THREE.Vector3[]) => boolean) {
  const [position, normal] = [geometry.getAttribute("position"), geometry.getAttribute("normal")];
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const lists: [number[], number[]][] = [
    [[], []],
    [[], []]
  ];
  for (let i = 0; i < position.count; i += 3) {
    corners.forEach((corner, k) => corner.fromBufferAttribute(position, i + k));
    const [places, normals] = lists[pass(i / 3, corners) ? 0 : 1];
    corners.forEach((corner, k) => {
      places.push(...corner.toArray());
      normals.push(normal.getX(i + k), normal.getY(i + k), normal.getZ(i + k));
    });
  }
  return lists.map(([places, normals]) => {
    const part = new THREE.BufferGeometry();
    part.setAttribute("position", new THREE.Float32BufferAttribute(places, 3));
    part.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    return part;
  }) as [THREE.BufferGeometry, THREE.BufferGeometry];
}

/** The side of a part that faces out along y gets a picture, `place` = where on it (0 to 1, from its top left corner). */
function putPicture(
  geometry: THREE.BufferGeometry,
  side: 1 | -1,
  place: (x: number, z: number, box: THREE.Box3) => [number, number]
) {
  const box = boxOf(geometry);
  const face = side > 0 ? box.max.y : box.min.y;
  const [front, rest] = split(geometry, (_, corners) => corners.every((corner) => Math.abs(corner.y - face) < 0.0003));
  const position = front.getAttribute("position");
  const uv = Array.from({ length: position.count }, (_, i) => place(position.getX(i), position.getZ(i), box)).flat();
  front.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return [front, rest] as const;
}

/**
 * A sign's digits, and the plate they stand on: 3.5 mm thick, leaning 30 deg back. What is right behind the digits goes with them,
 * or it would show around them in Low power. Next to them are the screw holes.
 */
function splitSign(geometry: THREE.BufferGeometry) {
  const { min, max } = boxOf(geometry);
  const out = new THREE.Vector3(min.x + max.x > 0 ? 0.5 : -0.5, 0, Math.sqrt(0.75));
  const position = geometry.getAttribute("position");
  const corner = new THREE.Vector3();
  let back = Infinity;
  for (let i = 0; i < position.count; i++) back = Math.min(back, corner.fromBufferAttribute(position, i).dot(out));
  return split(geometry, (_, corners) => {
    const heights = corners.map((corner) => corner.dot(out) - back);
    const behind = Math.min(...heights) > 0.0033 && corners.every((corner) => Math.abs(corner.y) < 0.0765);
    return behind || Math.max(...heights) > 0.0037;
  });
}

/** The stickers at the back, on the outside of the clear sheet there. */
function makeStickers(sheet: number) {
  const { left, right, top, bottom } = STICKERS_AT;
  const out = sheet - 0.0003;
  const corners = [
    [left, top, 0, 0],
    [left, bottom, 0, 1],
    [right, bottom, 1, 1],
    [left, top, 0, 0],
    [right, bottom, 1, 1],
    [right, top, 1, 0]
  ];
  const geometry = new THREE.BufferGeometry();
  const list = (values: number[][], size: number) => new THREE.Float32BufferAttribute(values.flat(), size);
  geometry.setAttribute(
    "position",
    list(
      corners.map(([y, z]) => [out, y, z]),
      3
    )
  );
  geometry.setAttribute(
    "normal",
    list(
      corners.map(() => [-1, 0, 0]),
      3
    )
  );
  geometry.setAttribute(
    "uv",
    list(
      corners.map(([, , u, v]) => [u, v]),
      2
    )
  );
  return geometry;
}

/**
 * A mecanum wheel's rollers, and the rest of it. It is one piece in the export. A roller is a barrel of twelve long strips; whatever
 * else is inside a barrel is its ends.
 */
function splitWheel(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute("position");
  const count = position.count / 3;
  // Corners in the same place are one, and long flat triangles that share corners are one roller
  const ids = new Map<string, number>();
  const corner = Array.from({ length: position.count }, (_, i) => {
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map((v) => Math.round(v * 5e4)).join();
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key)!;
  });
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const long: number[] = [];
  for (let t = 0; t < count; t++) {
    [a, b, c].forEach((v, k) => v.fromBufferAttribute(position, t * 3 + k));
    const sides = [a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)].sort((p, q) => p - q);
    const area = b.sub(a).cross(c.sub(a)).length() / 2;
    if (sides[0] > 0.0015 && sides[0] < 0.0055 && sides[2] > 0.015 && sides[2] < 0.022 && area > 2.2e-5) long.push(t);
  }
  const group = [...ids.values()];
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
  for (const t of long) for (const k of [1, 2]) group[root(corner[t * 3 + k])] = root(corner[t * 3]);
  const barrels = new Map<number, THREE.Vector3[]>();
  for (const t of long)
    for (let k = 0; k < 3; k++) {
      const at = root(corner[t * 3]);
      if (!barrels.has(at)) barrels.set(at, []);
      barrels.get(at)!.push(new THREE.Vector3().fromBufferAttribute(position, t * 3 + k));
    }
  const rollers = [...barrels.values()]
    .filter((points) => points.length > 60)
    .map((points) => {
      const middle = points.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(points.length);
      // Its axis: where it is longest
      const axis = new THREE.Vector3();
      for (const p of points) {
        const out = p.clone().sub(middle);
        axis.addScaledVector(out, out.lengthSq() * (out.dot(axis) < 0 ? -1 : 1));
      }
      for (let i = 0; i < 20; i++) {
        const next = new THREE.Vector3();
        for (const p of points) next.addScaledVector(p.clone().sub(middle), p.clone().sub(middle).dot(axis));
        axis.copy(next.normalize());
      }
      const along = (p: THREE.Vector3) => Math.abs(p.clone().sub(middle).dot(axis));
      const out = (p: THREE.Vector3) => p.clone().sub(middle).cross(axis).length();
      const [half, radius] = [Math.max(...points.map(along)) + 2e-4, Math.max(...points.map(out)) + 2e-4];
      return (p: THREE.Vector3) => along(p) < half && out(p) < radius;
    });
  if (rollers.length !== 11) throw new Error("Found " + rollers.length + " rollers on a wheel instead of 11.");
  return split(geometry, (_, corners) => rollers.some((inside) => corners.every(inside)));
}

/** Collects what one file holds, by what it is made of. */
class Model {
  private parts = new Map<string, { look: Look; list: THREE.BufferGeometry[] }>();

  add(look: Look, geometry: THREE.BufferGeometry) {
    const key = JSON.stringify(look);
    if (!this.parts.has(key)) this.parts.set(key, { look, list: [] });
    this.parts.get(key)!.list.push(geometry);
  }

  addPiece(piece: Piece) {
    const { name, color, geometry } = piece;
    const found = LOOKS.find(
      ([colors, names]) => names.test(name) && (colors === "" || new RegExp("^(" + colors + ")$").test(color))
    );
    const [r, g, b] = color.split(",").map(Number);
    const thin = thinOut(found?.[2].opacity === undefined ? closeUp(geometry) : geometry, detailOf(piece));
    if (thin.getIndex()!.count > 0) this.add(found?.[2] ?? plastic((r << 16) | (g << 8) | b), thin);
  }

  /** What is behind something from everywhere goes. Clear plastic is in nobody's way. */
  private dropHidden() {
    const solid = [...this.parts.values()].filter(
      ({ look }) => look.opacity === undefined && look.picture === undefined
    );
    onlySeen(
      solid.flatMap(({ list }) => list),
      THOROUGH
    );
    // (Too fine to change anything, but it leaves out the corners nobody needs)
    for (const part of solid)
      part.list = part.list.map((geometry) => thinOut(geometry, 1e-5)).filter((g) => g.getIndex()!.count > 0);
    for (const [key, { list }] of this.parts) if (list.length === 0) this.parts.delete(key);
  }

  write(file: string) {
    this.dropHidden();
    const json: Record<string, any> = {
      asset: { version: "2.0", generator: "CheeseSim tools/robot/dress.ts" },
      scene: 0,
      scenes: [{ nodes: [] as number[] }],
      nodes: [],
      meshes: [],
      materials: [],
      accessors: [],
      bufferViews: [],
      buffers: [{ byteLength: 0 }]
    };
    const chunks: Buffer[] = [];
    let length = 0;
    const view = (list: Float32Array | Uint16Array | Uint32Array | Buffer, target?: number) => {
      const bytes = Buffer.from(list.buffer, list.byteOffset, list.byteLength);
      const padded = Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4)]);
      chunks.push(padded);
      json.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, ...(target ? { target } : {}) });
      length += padded.length;
      return json.bufferViews.length - 1;
    };
    const accessor = (list: Float32Array | Uint16Array | Uint32Array, size: number, more = {}) => {
      const componentType = list instanceof Float32Array ? 5126 : list instanceof Uint16Array ? 5123 : 5125;
      const type = ["", "SCALAR", "VEC2", "VEC3"][size];
      const bufferView = view(list, size === 1 ? 34963 : 34962);
      json.accessors.push({ bufferView, componentType, count: list.length / size, type, ...more });
      return json.accessors.length - 1;
    };
    let triangles = 0;
    for (const { look, list } of this.parts.values()) {
      const geometry = mergeGeometries(list);
      const position = geometry.getAttribute("position").array as Float32Array;
      const box = boxOf(geometry);
      const attributes: Record<string, number> = {
        POSITION: accessor(position, 3, { min: box.min.toArray(), max: box.max.toArray() }),
        NORMAL: accessor(geometry.getAttribute("normal").array as Float32Array, 3)
      };
      if (look.picture !== undefined)
        attributes.TEXCOORD_0 = accessor(geometry.getAttribute("uv").array as Float32Array, 2);
      const index = geometry.getIndex();
      const count = position.length / 3;
      triangles += (index?.count ?? count) / 3;
      const color = new THREE.Color(look.color);
      const material: Record<string, any> = {
        name: look.material,
        doubleSided: true,
        ...(look.opacity !== undefined
          ? { alphaMode: "BLEND" }
          : look.picture !== undefined
          ? { alphaMode: "MASK" }
          : {}),
        pbrMetallicRoughness: {
          baseColorFactor: [...color.toArray(), look.opacity ?? 1],
          metallicFactor: look.material === "Metal" ? 1 : 0,
          roughnessFactor: look.material === "Metal" ? 0.35 : 0.5
        }
      };
      if (look.picture !== undefined) {
        const bufferView = view(fs.readFileSync(path.join(HERE, look.picture)));
        json.images = [...(json.images ?? []), { bufferView, mimeType: "image/png", name: look.picture }];
        json.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }];
        json.textures = [...(json.textures ?? []), { source: json.images.length - 1, sampler: 0 }];
        material.pbrMetallicRoughness.baseColorTexture = { index: json.textures.length - 1 };
      }
      json.materials.push(material);
      const primitive: Record<string, any> = { attributes, material: json.materials.length - 1 };
      if (index !== null) {
        const numbers = index.array;
        primitive.indices = accessor(count < 65536 ? new Uint16Array(numbers) : new Uint32Array(numbers), 1);
      }
      const name = look.material + (look.picture === undefined ? " " + color.getHexString() : "");
      json.meshes.push({ name, primitives: [primitive], extras: { onlySeen: true } });
      json.nodes.push({ name, mesh: json.meshes.length - 1 });
      json.scenes[0].nodes.push(json.nodes.length - 1);
    }
    json.buffers[0].byteLength = length;
    const data = writeGlb(json, Buffer.concat(chunks));
    fs.writeFileSync(path.join(to, file), data);
    console.log(
      file.padEnd(12),
      (data.length / 1e6).toFixed(2) + " MB",
      Math.round(triangles / 1000) + "k triangles",
      json.meshes.length + " materials"
    );
  }
}

// -------------------------------------------------------------------------------------------- The frame

const frame = new Model();
for (const piece of await readPieces("model.glb", 90)) {
  // The plates over the hubs carry the logo, the right way around on both sides
  if (piece.name === "Part 12" && piece.color === "67,65,65") {
    const side = boxOf(piece.geometry).max.y > 0 ? 1 : -1;
    const [front, rest] = putPicture(piece.geometry, side, (x, z, { min, max }) => [
      side > 0 ? (max.x - x) / (max.x - min.x) : (x - min.x) / (max.x - min.x),
      (max.z - z) / (max.z - min.z)
    ]);
    frame.add(LOGO, front);
    frame.addPiece({ ...piece, geometry: rest });
  } else if (piece.name === "Sign Base") {
    // The digits stand out of its plate, through the red one
    const [digits, plate] = splitSign(piece.geometry);
    frame.add(DIGITS, thinOut(digits, detailOf(piece)));
    frame.add(SIGN_PLATE, thinOut(plate, detailOf(piece)));
  } else if (piece.name === "Part 33") {
    // The clear sheet over the back. Its inside lies flat on the frame: only one of the two can be drawn there
    const { min, max } = boxOf(piece.geometry);
    const [, outside] = split(piece.geometry, (_, corners) => corners.every((corner) => corner.x > max.x - 0.0003));
    frame.addPiece({ ...piece, geometry: outside });
    frame.add(STICKERS, makeStickers(min.x));
  } else frame.addPiece(piece);
}
frame.write("model.glb");

// -------------------------------------------------------------------------------------------- Turret and hood

/** How far the turret is turned in the export (deg): the hood's side plates face left when it looks ahead. */
async function turretTurn(): Promise<number> {
  const plate = (await readPieces("model_0.glb", 90)).find((piece) => piece.name === "Part 11")!;
  const [position, normal] = [plate.geometry.getAttribute("position"), plate.geometry.getAttribute("normal")];
  const [a, b, c, out] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  // How much of it faces each way, to a tenth of a degree
  const areas = new Map<number, number>();
  for (let i = 0; i < position.count; i += 3) {
    [a, b, c].forEach((v, k) => v.fromBufferAttribute(position, i + k));
    out.fromBufferAttribute(normal, i);
    if (Math.abs(out.z) > 0.01) continue;
    const way = Math.round((Math.atan2(-out.x, out.y) * 1800) / Math.PI);
    areas.set(way, (areas.get(way) ?? 0) + b.sub(a).cross(c.sub(a)).length());
  }
  const [most] = [...areas].filter(([way]) => Math.abs(way) < 900).sort((p, q) => q[1] - p[1])[0];
  return most / 10;
}

const turn = await turretTurn();
const turret = new Model();
const hood = new Model();
const disc = new Model();
const onTurret = await readPieces("model_0.glb", 90 - turn);
const isDisc = (piece: Piece) => piece.name === "Part 1" && piece.color === "118,255,52";
const middleOf = (piece: Piece) => boxOf(piece.geometry).getCenter(new THREE.Vector3());
const axle = middleOf(onTurret.find(isDisc)!);
/** The disc's hub, shaft and gear turn with it. */
const onAxle = (piece: Piece) => {
  const from = middleOf(piece).sub(axle);
  return !piece.name.includes("Bearing") && Math.hypot(from.x, from.z) < 0.0015 && Math.abs(from.y) < 0.03;
};
for (const piece of onTurret) {
  if (isDisc(piece)) {
    // The disc: its art was drawn around its middle, 1232 units across at 12 to a millimeter
    const wide = 1.232 / 12;
    const [front, rest] = putPicture(piece.geometry, 1, (x, z, { min, max }) => [
      0.5 - (x - (min.x + max.x) / 2) / wide,
      0.5 - (z - (min.z + max.z) / 2) / wide
    ]);
    disc.add(DISC, front);
    disc.addPiece({ ...piece, color: "54,255,51", geometry: rest });
  } else if (["Part 8", "Part 11", "Spur gear (80 teeth)"].includes(piece.name)) hood.addPiece(piece);
  else (onAxle(piece) ? disc : turret).addPiece(piece);
}
console.log(
  "The turret was turned " + turn.toFixed(2) + " deg. The disc's axle (m): " + axle.toArray().map((v) => v.toFixed(5))
);
turret.write("model_0.glb");

// -------------------------------------------------------------------------------------------- The arm and the wheels

const arm = new Model();
for (const piece of await readPieces("model_1.glb", 90)) arm.addPiece(piece);
arm.write("model_1.glb");

for (const file of ["model_2.glb", "model_3.glb", "model_4.glb", "model_5.glb"]) {
  const wheel = new Model();
  for (const piece of await readPieces(file, 90)) {
    if (!piece.name.includes("Mecanum")) {
      wheel.addPiece(piece);
      continue;
    }
    const [rollers, plates] = splitWheel(piece.geometry);
    wheel.add(RUBBER, thinOut(rollers, detailOf(piece)));
    wheel.add(GOLD, thinOut(plates, detailOf(piece)));
  }
  wheel.write(file);
}
hood.write("model_6.glb");
disc.write("model_7.glb");
