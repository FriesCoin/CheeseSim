// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";

/** Gives each different row of whole numbers a number of its own, in the order they come. (A Map with text keys takes five times as long.) */
class Numbers {
  count = 0;
  private slots: Int32Array;
  private rows: Int32Array;

  constructor(
    most: number,
    private width: number
  ) {
    let size = 16;
    while (size < most * 2) size *= 2;
    this.slots = new Int32Array(size).fill(-1);
    this.rows = new Int32Array(Math.max(1, most) * width);
  }

  of(a: number, b: number, c: number, d = 0): number {
    const { slots, rows, width } = this;
    const mask = slots.length - 1;
    let hash = Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791) ^ Math.imul(d, 50331653);
    hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
    for (let slot = (hash ^ (hash >>> 13)) & mask; ; slot = (slot + 1) & mask) {
      const found = slots[slot];
      if (found < 0) {
        const row = this.count++;
        slots[slot] = row;
        rows[row * width] = a;
        rows[row * width + 1] = b;
        rows[row * width + 2] = c;
        if (width > 3) rows[row * width + 3] = d;
        return row;
      }
      const at = found * width;
      if (rows[at] === a && rows[at + 1] === b && rows[at + 2] === c && (width === 3 || rows[at + 3] === d))
        return found;
    }
  }
}

/** Whether a triangle goes around the other way than its corners face. (Corners that moved can turn a small one over.) */
function isTurnedOver(at: Float32Array, out: Float32Array, p: number, q: number, r: number): boolean {
  const ax = at[q] - at[p];
  const ay = at[q + 1] - at[p + 1];
  const az = at[q + 2] - at[p + 2];
  const bx = at[r] - at[p];
  const by = at[r + 1] - at[p + 1];
  const bz = at[r + 2] - at[p + 2];
  const x = (ay * bz - az * by) * (out[p] + out[q] + out[r]);
  const y = (az * bx - ax * bz) * (out[p + 1] + out[q + 1] + out[r + 1]);
  const z = (ax * by - ay * bx) * (out[p + 2] + out[q + 2] + out[r + 2]);
  return x + y + z < 0;
}

/**
 * A lighter copy of a CAD model. Corners in the same `size` (m) cube become one, and triangles that lose their area to that
 * go: screws, threads and fillets too small to see are most of a robot's triangles. Edges stay sharp, colors stay put. What is left goes
 * around the way its corners face: only that side of it is drawn.
 */
export default function thinOut(source: THREE.BufferGeometry, size: number): THREE.BufferGeometry {
  const position = source.getAttribute("position");
  const normal = source.getAttribute("normal");
  const color = source.getAttribute("color") as THREE.BufferAttribute | undefined;
  const index = source.getIndex();
  const count = position.count;

  // Which cube each corner is in, and the middle of the corners in it
  const cubes = new Numbers(count, 3);
  const cubeOf = new Int32Array(count);
  const sums = new Float64Array(count * 3);
  const amounts = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const cube = cubes.of(Math.round(x / size), Math.round(y / size), Math.round(z / size));
    cubeOf[i] = cube;
    sums[cube * 3] += x;
    sums[cube * 3 + 1] += y;
    sums[cube * 3 + 2] += z;
    amounts[cube]++;
  }

  // Corners stay apart where the surface turns or changes color, or edges would look melted
  const corners = new Numbers(count, 3);
  const outPosition = new Float32Array(count * 3);
  const outNormal = new Float32Array(count * 3);
  const outColor = new Uint8Array(color === undefined ? 0 : count * 3);
  const cornerOf = (i: number): number => {
    const cube = cubeOf[i];
    const [nx, ny, nz] = [normal.getX(i), normal.getY(i), normal.getZ(i)];
    const turned = ((Math.round(nx * 2.5) + 4) << 8) | ((Math.round(ny * 2.5) + 4) << 4) | (Math.round(nz * 2.5) + 4);
    const shade =
      color === undefined ? 0 : (color.array[i * 3] << 16) | (color.array[i * 3 + 1] << 8) | color.array[i * 3 + 2];
    const before = corners.count;
    const corner = corners.of(cube, turned, shade);
    if (corner === before) {
      const at = corner * 3;
      for (let k = 0; k < 3; k++) outPosition[at + k] = sums[cube * 3 + k] / amounts[cube];
      outNormal[at] = nx;
      outNormal[at + 1] = ny;
      outNormal[at + 2] = nz;
      if (color !== undefined) for (let k = 0; k < 3; k++) outColor[at + k] = color.array[i * 3 + k];
    }
    return corner;
  };

  const total = index === null ? count : index.count;
  const triangles = new Uint32Array(total);
  let used = 0;
  const seen = new Numbers(total / 3, 3);
  for (let k = 0; k + 2 < total; k += 3) {
    const a = index === null ? k : index.getX(k);
    const b = index === null ? k + 1 : index.getX(k + 1);
    const c = index === null ? k + 2 : index.getX(k + 2);
    const [ca, cb, cc] = [cubeOf[a], cubeOf[b], cubeOf[c]];
    if (ca === cb || cb === cc || ca === cc) continue;
    const [p, q, r] = [cornerOf(a), cornerOf(b), cornerOf(c)];
    // Two thin sheets can land on each other: once is enough
    const low = Math.min(p, q, r);
    const high = Math.max(p, q, r);
    const before = seen.count;
    if (seen.of(low, p + q + r - low - high, high) !== before) continue;
    const over = isTurnedOver(outPosition, outNormal, p * 3, q * 3, r * 3);
    triangles[used++] = p;
    triangles[used++] = over ? r : q;
    triangles[used++] = over ? q : r;
  }

  const result = new THREE.BufferGeometry();
  const kept = corners.count * 3;
  result.setAttribute("position", new THREE.BufferAttribute(outPosition.slice(0, kept), 3));
  result.setAttribute("normal", new THREE.BufferAttribute(outNormal.slice(0, kept), 3));
  if (color !== undefined)
    result.setAttribute("color", new THREE.BufferAttribute(outColor.slice(0, kept), 3, color.normalized));
  result.setIndex(new THREE.BufferAttribute(triangles.slice(0, used), 1));
  return result;
}
