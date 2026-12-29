// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";

/** The smallest detail worth drawing (m). Cinematic draws the CAD as it is. */
export const DETAIL = { standard: 0.002, "low-power": 0.005 };

/**
 * A lighter copy of a CAD model. Corners in the same `size` (m) cube become one, and triangles that lose their area to that
 * go: screws, threads and fillets too small to see are most of a robot's triangles. Edges stay sharp, colors stay put.
 */
export default function thinOut(source: THREE.BufferGeometry, size: number): THREE.BufferGeometry {
  const position = source.getAttribute("position");
  const normal = source.getAttribute("normal");
  const color = source.getAttribute("color") as THREE.BufferAttribute | undefined;
  const index = source.getIndex();
  const count = position.count;

  // Which cube each corner is in, and the middle of the corners in it
  const cubes = new Map<string, number>();
  const cubeOf = new Uint32Array(count);
  const sums: number[] = [];
  for (let i = 0; i < count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const key = Math.round(x / size) + "," + Math.round(y / size) + "," + Math.round(z / size);
    let cube = cubes.get(key);
    if (cube === undefined) {
      cube = cubes.size;
      cubes.set(key, cube);
      sums.push(0, 0, 0, 0);
    }
    cubeOf[i] = cube;
    sums[cube * 4] += x;
    sums[cube * 4 + 1] += y;
    sums[cube * 4 + 2] += z;
    sums[cube * 4 + 3]++;
  }

  // Corners stay apart where the surface turns or changes color, or edges would look melted
  const corners = new Map<string, number>();
  const outPosition: number[] = [];
  const outNormal: number[] = [];
  const outColor: number[] = [];
  const cornerOf = (i: number): number => {
    const cube = cubeOf[i];
    const n = [normal.getX(i), normal.getY(i), normal.getZ(i)];
    const c = color === undefined ? [] : [color.array[i * 3], color.array[i * 3 + 1], color.array[i * 3 + 2]];
    const key = cube + "," + n.map((v) => Math.round(v * 2.5)).join() + "," + c.join();
    let corner = corners.get(key);
    if (corner === undefined) {
      corner = corners.size;
      corners.set(key, corner);
      const total = sums[cube * 4 + 3];
      outPosition.push(sums[cube * 4] / total, sums[cube * 4 + 1] / total, sums[cube * 4 + 2] / total);
      outNormal.push(...n);
      outColor.push(...c);
    }
    return corner;
  };

  const triangles: number[] = [];
  const seen = new Set<string>();
  const corner = (k: number) => (index === null ? k : index.getX(k));
  const total = index === null ? count : index.count;
  for (let k = 0; k + 2 < total; k += 3) {
    const [a, b, c] = [corner(k), corner(k + 1), corner(k + 2)];
    const [ca, cb, cc] = [cubeOf[a], cubeOf[b], cubeOf[c]];
    if (ca === cb || cb === cc || ca === cc) continue;
    const [p, q, r] = [cornerOf(a), cornerOf(b), cornerOf(c)];
    // Two thin sheets can land on each other: once is enough
    const key = [p, q, r].sort((m, n) => m - n).join();
    if (seen.has(key)) continue;
    seen.add(key);
    triangles.push(p, q, r);
  }

  const result = new THREE.BufferGeometry();
  result.setAttribute("position", new THREE.Float32BufferAttribute(outPosition, 3));
  result.setAttribute("normal", new THREE.Float32BufferAttribute(outNormal, 3));
  if (color !== undefined)
    result.setAttribute("color", new THREE.BufferAttribute(new Uint8Array(outColor), 3, color.normalized));
  result.setIndex(triangles);
  return result;
}
