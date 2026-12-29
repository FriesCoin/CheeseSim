// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { GraphicsMode } from "../../../Preferences";
import { FINE, ROUGH } from "../layers";
import { LEVELS, ROUGH_DETAIL } from "../levels";
import thinOut from "../thinOut";

/** Flat things look the same with far fewer corners (m). */
const FLAT_DETAIL = 0.003;

/** The plate behind a sticker may have moved in front of it by that: puts the sticker a little farther out. */
export function pushOut(mesh: THREE.Mesh, mode: GraphicsMode): THREE.Mesh {
  const at = mesh.geometry.getAttribute("position");
  const out = mesh.geometry.getAttribute("normal");
  const by = LEVELS[mode][0] * 1.2;
  for (let i = 0; i < at.count; i++)
    at.setXYZ(i, at.getX(i) + out.getX(i) * by, at.getY(i) + out.getY(i) * by, at.getZ(i) + out.getZ(i) * by);
  return mesh;
}

/**
 * The parts of a CAD model the way they are drawn: each from fine to coarse (levels.ts), and one rough copy of all of them for the shadow
 * (layers.ts).
 *
 * @param coarser More levels than others have (m).
 */
export function makeCopies(meshes: THREE.Mesh[], mode: GraphicsMode, coarser: number[] = []): THREE.Mesh[] {
  const levels = [...LEVELS[mode], ...coarser];
  const copies: THREE.Mesh[] = [];
  const shadow: THREE.BufferGeometry[] = [];
  for (const mesh of meshes) {
    const flat = mesh.name === "carpet";
    // The floor is what the shadows fall on, and light goes through clear plastic. They have few corners as it is
    if (flat || mesh.name === "transparent") {
      mesh.geometry = thinOut(mesh.geometry, flat ? Math.max(FLAT_DETAIL, levels[0]) : levels[0]);
      if (mode !== "low-power") mesh.layers.set(FINE);
      copies.push(mesh);
      continue;
    }
    const finest = thinOut(mesh.geometry, levels[0]);
    finest.computeBoundingSphere();
    let geometry = finest;
    for (const detail of levels) {
      if (detail !== levels[0]) geometry = thinOut(geometry, detail);
      // The same for all of them, so that always exactly one is shown
      geometry.boundingSphere = finest.boundingSphere;
      const copy = new THREE.Mesh(geometry, mesh.material);
      copy.name = mesh.name;
      copy.userData.detail = detail;
      if (mode !== "low-power") copy.layers.set(FINE);
      copies.push(copy);
    }
    if (mode === "low-power") continue;
    const rough = thinOut(finest, ROUGH_DETAIL);
    rough.deleteAttribute("normal");
    rough.deleteAttribute("color");
    shadow.push(rough);
  }
  if (shadow.length > 0) {
    const rough = new THREE.Mesh(mergeGeometries(shadow)!);
    rough.name = "shadow";
    rough.layers.set(ROUGH);
    rough.castShadow = true;
    copies.push(rough);
  }
  return copies;
}
