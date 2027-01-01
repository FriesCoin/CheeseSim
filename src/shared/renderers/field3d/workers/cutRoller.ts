// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Takes the intake roller out of a robot's body model, so that it can spin. The roller is found by its shape: the frontmost
 * round thing low in the front whose axis goes across the robot, and everything on the same axle.
 */

import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const IN = 0.0254;
/** Closer than this to the axle's middle is on the axle (m). */
const ON_AXLE = 0.004;

/** Triangles that hang together, in the robot's frame (x ahead, y left, z up). */
type Piece = { mesh: THREE.Mesh; corners: number[]; box: THREE.Box3; middle: THREE.Vector3; radius: number };

function piecesOf(mesh: THREE.Mesh): Piece[] {
  const position = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.getIndex();
  const count = index?.count ?? position.count;
  const at = (k: number) => (index === null ? k : index.getX(k));
  const points = Array.from({ length: position.count }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
  );
  // Corners in the same place are one
  const places = new Map<string, number>();
  const place = points.map((p) => {
    const key = p
      .toArray()
      .map((v) => Math.round(v * 5e4))
      .join();
    if (!places.has(key)) places.set(key, places.size);
    return places.get(key)!;
  });
  const group = Array.from({ length: places.size }, (_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
  for (let k = 0; k + 2 < count; k += 3)
    for (const j of [1, 2]) group[root(place[at(k + j)])] = root(place[at(k)]);

  const found = new Map<number, number[]>();
  for (let k = 0; k + 2 < count; k += 3) {
    const id = root(place[at(k)]);
    if (!found.has(id)) found.set(id, []);
    found.get(id)!.push(at(k), at(k + 1), at(k + 2));
  }
  return [...found.values()].map((corners) => {
    const box = new THREE.Box3();
    for (const i of corners) box.expandByPoint(points[i]);
    const middle = box.getCenter(new THREE.Vector3());
    let radius = 0;
    for (const i of corners) radius = Math.max(radius, Math.hypot(points[i].x - middle.x, points[i].z - middle.z));
    return { mesh, corners, box, middle, radius };
  });
}

/** Round about an axis across the robot, wheel sized, low and in front. */
function isWheel({ box, middle, radius }: Piece): boolean {
  const size = box.getSize(new THREE.Vector3());
  return (
    size.x > 1.4 * IN &&
    size.x < 4.5 * IN &&
    Math.abs(size.x - size.z) < 0.08 * size.x &&
    radius < 0.53 * size.x && // A square plate's corners reach farther
    middle.x > 3 * IN &&
    middle.z < 6 * IN
  );
}

/** The mesh with only these corners. */
function only(mesh: THREE.Mesh, corners: number[]): THREE.BufferGeometry {
  const geometry = mesh.geometry.clone();
  if (geometry.getIndex() === null)
    geometry.setIndex(Array.from({ length: geometry.getAttribute("position").count }, (_, i) => i));
  geometry.setIndex(corners);
  return mergeVertices(geometry.toNonIndexed());
}

/** Moves the roller from `body` into `part`. Returns where its axle is (null = none was found, nothing moved). */
export default function cutRoller(body: THREE.Object3D, part: THREE.Object3D): [number, number, number] | null {
  body.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  body.traverse((object) => {
    if (object instanceof THREE.Mesh) meshes.push(object);
  });
  const pieces = meshes.flatMap(piecesOf);
  const wheels = pieces.filter(isWheel);
  if (wheels.length === 0) return null;

  const front = wheels.reduce((a, b) => (b.middle.x > a.middle.x ? b : a));
  const onAxle = (p: Piece) => Math.hypot(p.middle.x - front.middle.x, p.middle.z - front.middle.z) < ON_AXLE;
  const radius = Math.max(...wheels.filter(onAxle).map((p) => p.radius));
  const moving = new Set(pieces.filter((p) => onAxle(p) && p.radius <= radius * 1.02));

  for (const mesh of meshes) {
    const mine = pieces.filter((p) => p.mesh === mesh);
    const gone = mine.filter((p) => moving.has(p)).flatMap((p) => p.corners);
    if (gone.length === 0) continue;
    const moved = new THREE.Mesh(only(mesh, gone).applyMatrix4(mesh.matrixWorld), mesh.material);
    moved.name = mesh.name;
    moved.userData = { ...mesh.userData };
    part.add(moved);
    const stays = mine.filter((p) => !moving.has(p)).flatMap((p) => p.corners);
    if (stays.length === 0) mesh.removeFromParent();
    else mesh.geometry = only(mesh, stays);
  }
  return [front.middle.x, 0, front.middle.z];
}
