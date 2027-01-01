// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Takes the intake's rollers out of a robot's body model, so that they can spin. They are found by their shape, on axles
 * across the robot: round wheels, and rings of small rollers around a shaft (omni wheels).
 */

import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const IN = 0.0254;
/** Closer than this to the axle's middle is on the axle (m). */
const ON_AXLE = 0.004;

/** Triangles that hang together, in the robot's frame (x ahead, y left, z up). */
type Piece = {
  mesh: THREE.Mesh;
  corners: number[];
  points: THREE.Vector3[];
  box: THREE.Box3;
  middle: THREE.Vector3;
  size: THREE.Vector3;
};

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
    const mine = [...new Set(corners)].map((i) => points[i]);
    const box = new THREE.Box3().setFromPoints(mine);
    const middle = box.getCenter(new THREE.Vector3());
    return { mesh, corners, points: mine, box, middle, size: box.getSize(new THREE.Vector3()) };
  });
}

/** How far a piece's middle is from an axle, and how far the piece reaches from it. */
const off = (p: Piece, axle: THREE.Vector3) => Math.hypot(p.middle.x - axle.x, p.middle.z - axle.z);
const reach = (p: Piece, axle: THREE.Vector3) =>
  p.points.reduce((far, q) => Math.max(far, Math.hypot(q.x - axle.x, q.z - axle.z)), 0);

/** Where the intake and the way to the shooter are. */
const inIntake = ({ middle }: Piece) => middle.x > -2 * IN && middle.z < 7 * IN;

/** Round about an axis across the robot, and wheel sized. (A motor is thinner) */
function isWheel(p: Piece): boolean {
  const { size, middle } = p;
  return (
    size.x > 1.6 * IN &&
    size.x < 4.5 * IN &&
    Math.abs(size.x - size.z) < 0.15 * size.x &&
    reach(p, middle) < 0.58 * Math.max(size.x, size.z) // A square plate's corners reach farther
  );
}

const isShaft = ({ size }: Piece) => size.y > 0.05 && size.x < 0.016 && size.z < 0.016;

/** Six or more alike pieces, all as far from the shaft: the small rollers of an omni wheel. */
function ringAround(pieces: Piece[], axle: THREE.Vector3): Piece[] {
  const rings = new Map<string, Piece[]>();
  for (const p of pieces) {
    const far = off(p, axle);
    if (far < 0.012 || far > 2 * IN || p.size.length() > 2 * IN) continue;
    const key = [far, p.size.y].map((v) => Math.round(v / 0.003)).join();
    if (!rings.has(key)) rings.set(key, []);
    rings.get(key)!.push(p);
  }
  // All around it, not a row of screws on one side
  return [...rings.values()]
    .filter((ring) => {
      const quarters = new Set(ring.map((p) => `${p.middle.x > axle.x} ${p.middle.z > axle.z}`));
      return ring.length >= 6 && quarters.size === 4;
    })
    .flat();
}

/** The mesh with only these corners. */
function only(mesh: THREE.Mesh, corners: number[]): THREE.BufferGeometry {
  const geometry = mesh.geometry.clone();
  geometry.setIndex(corners);
  return mergeVertices(geometry.toNonIndexed());
}

/** Moves each axle's rollers from `body` into a group of its own. */
export default function cutRollers(body: THREE.Object3D): { group: THREE.Group; axle: [number, number, number] }[] {
  body.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  body.traverse((object) => {
    if (object instanceof THREE.Mesh) meshes.push(object);
  });
  const pieces = meshes.flatMap(piecesOf);
  const near = pieces.filter(inIntake);

  const taken = new Set<Piece>();
  const found: { axle: THREE.Vector3; moving: Piece[] }[] = [];
  for (const candidate of [...near.filter(isShaft), ...near.filter(isWheel)]) {
    const axle = candidate.middle;
    if (found.some((other) => Math.hypot(other.axle.x - axle.x, other.axle.z - axle.z) < ON_AXLE)) continue;
    const wheels = [...near.filter((p) => off(p, axle) < ON_AXLE && isWheel(p)), ...ringAround(near, axle)];
    if (wheels.length === 0) continue;
    const radius = Math.max(...wheels.map((p) => reach(p, axle))) * 1.03;
    // What is on the axle itself, and what is inside a wheel: not the plates that go past it
    const moving = pieces.filter(
      (p) =>
        !taken.has(p) &&
        reach(p, axle) <= radius &&
        (off(p, axle) < ON_AXLE ||
          wheels.some((w) => p.middle.y > w.box.min.y - 0.008 && p.middle.y < w.box.max.y + 0.008))
    );
    if (moving.length === 0) continue;
    moving.forEach((p) => taken.add(p));
    found.push({ axle, moving });
  }

  const result = found.map(({ axle, moving }) => {
    const group = new THREE.Group();
    for (const mesh of meshes) {
      const corners = moving.filter((p) => p.mesh === mesh).flatMap((p) => p.corners);
      if (corners.length === 0) continue;
      const moved = new THREE.Mesh(only(mesh, corners).applyMatrix4(mesh.matrixWorld), mesh.material);
      moved.name = mesh.name;
      moved.userData = { ...mesh.userData };
      group.add(moved);
    }
    return { group, axle: [axle.x, 0, axle.z] as [number, number, number] };
  });
  for (const mesh of meshes) {
    const mine = pieces.filter((p) => p.mesh === mesh);
    const stays = mine.filter((p) => !taken.has(p)).flatMap((p) => p.corners);
    if (mine.every((p) => !taken.has(p))) continue;
    if (stays.length === 0) mesh.removeFromParent();
    else mesh.geometry = only(mesh, stays);
  }
  return result;
}
