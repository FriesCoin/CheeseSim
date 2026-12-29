// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Drops the triangles of a CAD model that nobody can see from anywhere: screws in their holes, the insides of motors, the sides of
 * parts that are pressed against each other. That is more than half of a robot.
 *
 * The model becomes a block of small cubes, full or empty. From a few spots on each triangle one looks out in many directions: if
 * something is in the way in all of them, it goes. Slots a few millimeters wide count as closed, so up close something may be missing.
 *
 * Pure, so `npm run test:extras` can check it.
 */

import * as THREE from "three";

type Care = {
  /** The cubes are this large (m). Nobody looks through a slot narrower than about one of them. */
  cube: number;
  /** With more of them than this it would take too long: they get larger. */
  mostCubes: number;
  /** In how many directions one looks, and from how many spots (for each cube's length of a triangle). */
  ways: number;
  spots: number;
};
const QUICK: Care = { cube: 0.004, mostCubes: 9e6, ways: 90, spots: 0.34 };
/** Takes a minute, and nothing is missing up close either: for the ready-made robot (tools/robot/dress.ts). */
export const THOROUGH: Care = { cube: 0.0014, mostCubes: 6e7, ways: 420, spots: 0.7 };

/** Room around the model, in cubes. */
const PAD = 3;

/** Directions, evenly all around. */
function allWays(count: number): Float64Array {
  const ways = new Float64Array(count * 3);
  for (let i = 0; i < count; i++) {
    const z = 1 - (2 * i + 1) / count;
    const r = Math.sqrt(1 - z * z);
    ways.set([r * Math.cos(i * 2.399963), r * Math.sin(i * 2.399963), z], i * 3);
  }
  return ways;
}

/** Spots all over a triangle, this many to the cube, its corners too. Stops when `use` says so, and tells whether it did. */
function over(
  at: Float32Array,
  a: number,
  b: number,
  c: number,
  dense: number,
  use: (x: number, y: number, z: number) => boolean
): boolean {
  const ux = at[b] - at[a];
  const uy = at[b + 1] - at[a + 1];
  const uz = at[b + 2] - at[a + 2];
  const vx = at[c] - at[a];
  const vy = at[c + 1] - at[a + 1];
  const vz = at[c + 2] - at[a + 2];
  const steps = Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz)) * dense) + 1;
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    for (let j = 0; j <= steps - i; j++) {
      const t = j / steps;
      if (use(at[a] + ux * s + vx * t, at[a + 1] + uy * s + vy * t, at[a + 2] + uz * s + vz * t)) return true;
    }
  }
  return false;
}

/** @param parts Everything solid, all in one frame, with a list of triangles. They keep their corners and get a shorter list. */
export default function onlySeen(parts: THREE.BufferGeometry[], care = QUICK) {
  const ways = allWays(care.ways);
  const bounds = new THREE.Box3();
  for (const part of parts) {
    part.computeBoundingBox();
    bounds.union(part.boundingBox!);
  }
  if (bounds.isEmpty()) return;
  const wide = bounds.getSize(new THREE.Vector3());
  const cube = Math.max(care.cube, Math.cbrt((wide.x * wide.y * wide.z) / care.mostCubes));
  const nx = Math.ceil(wide.x / cube) + 2 * PAD;
  const ny = Math.ceil(wide.y / cube) + 2 * PAD;
  const nz = Math.ceil(wide.z / cube) + 2 * PAD;
  const layer = nx * ny;
  const full = new Uint8Array(layer * nz);

  // The corners, counted in cubes
  const corners = parts.map((part) => {
    const position = part.getAttribute("position");
    const at = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      at[i * 3] = (position.getX(i) - bounds.min.x) / cube + PAD;
      at[i * 3 + 1] = (position.getY(i) - bounds.min.y) / cube + PAD;
      at[i * 3 + 2] = (position.getZ(i) - bounds.min.z) / cube + PAD;
    }
    return at;
  });
  parts.forEach((part, i) => {
    const index = part.getIndex()!;
    for (let k = 0; k + 2 < index.count; k += 3)
      over(corners[i], index.getX(k) * 3, index.getX(k + 1) * 3, index.getX(k + 2) * 3, 1.6, (x, y, z) => {
        full[(x | 0) + nx * (y | 0) + layer * (z | 0)] = 1;
        return false;
      });
  });

  parts.forEach((part, i) => {
    const index = part.getIndex()!;
    const normal = part.getAttribute("normal");
    const kept: number[] = [];
    for (let k = 0; k + 2 < index.count; k += 3) {
      const [a, b, c] = [index.getX(k), index.getX(k + 1), index.getX(k + 2)];
      let ox = normal.getX(a) + normal.getX(b) + normal.getX(c);
      let oy = normal.getY(a) + normal.getY(b) + normal.getY(c);
      let oz = normal.getZ(a) + normal.getZ(b) + normal.getZ(c);
      const length = Math.hypot(ox, oy, oz) || 1;
      ox /= length;
      oy /= length;
      oz /= length;
      const seen = over(corners[i], a * 3, b * 3, c * 3, care.spots, (x, y, z) => {
        for (let way = 0; way < ways.length; way += 3) {
          const dx = ways[way];
          const dy = ways[way + 1];
          const dz = ways[way + 2];
          if (dx * ox + dy * oy + dz * oz < 0.08) continue;
          // From a little in front of it, or its own cube would be in the way
          let qx = x + ox * 1.4;
          let qy = y + oy * 1.4;
          let qz = z + oz * 1.4;
          while (full[(qx | 0) + nx * (qy | 0) + layer * (qz | 0)] === 0) {
            qx += dx;
            qy += dy;
            qz += dz;
            if (qx < 1 || qy < 1 || qz < 1 || qx >= nx - 1 || qy >= ny - 1 || qz >= nz - 1) return true;
          }
        }
        return false;
      });
      if (seen) kept.push(a, b, c);
    }
    part.setIndex(new THREE.BufferAttribute(Uint32Array.from(kept), 1));
  });
}
