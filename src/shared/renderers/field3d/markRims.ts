// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";

/** A side of a sheet has at least this much of its area. */
const SIDE = 0.05;

/**
 * A clear sheet shows most at its cut edges: light that got into it comes out there. Colors those (and tight bends) black and the rest
 * white, for surfaces.ts to draw.
 */
export default function markRims(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = source.index === null ? source : source.toNonIndexed();
  const position = geometry.getAttribute("position");
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  // The ways the triangles face, and how much of the sheet faces each way
  const ways: { way: THREE.Vector3; area: number }[] = [];
  const wayOf: number[] = [];
  let total = 0;
  for (let i = 0; i + 2 < position.count; i += 3) {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1).sub(a);
    c.fromBufferAttribute(position, i + 2).sub(a);
    const out = b.clone().cross(c);
    const area = out.length() / 2;
    out.normalize();
    let found = ways.findIndex(({ way }) => Math.abs(way.dot(out)) > 0.985);
    if (found < 0) found = ways.push({ way: out, area: 0 }) - 1;
    ways[found].area += area;
    wayOf.push(found);
    total += area;
  }
  const color = new Uint8Array(position.count * 3);
  wayOf.forEach((way, i) => {
    if (ways[way].area > total * SIDE) color.fill(255, i * 9, i * 9 + 9);
  });
  geometry.setAttribute("color", new THREE.BufferAttribute(color, 3, true));
  return geometry;
}

/** The light in the edges of a HIVE has its alliance's color, wherever the HIVE turns. Without this it goes by the end of the field. */
export function tintRims(geometry: THREE.BufferGeometry, alliance: string) {
  const color = geometry.getAttribute("color");
  for (let i = 0; i < color.count; i++) {
    if (color.getY(i) > 0) continue;
    if (alliance === "red") color.setX(i, 1);
    else color.setZ(i, 1);
  }
}
