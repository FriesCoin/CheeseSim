// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * A model is there several times, from fine to coarse. What gets drawn is the coarsest one that still has everything as large as a dot
 * of the picture: from where you usually look that is a third of the triangles, and it looks the same.
 */

import * as THREE from "three";
import type { GraphicsMode } from "../../Preferences";

/** The smallest detail in each copy (m). */
export const LEVELS: Record<GraphicsMode, number[]> = {
  cinematic: [0.0007, 0.002, 0.004],
  standard: [0.002, 0.004],
  "low-power": [0.0035]
};
/** The smallest detail in what only casts a shadow (m). */
export const ROUGH_DETAIL = 0.008;
/** A detail may be missing if it is no larger than this many of the window's dots. With more, models look pixelated from far away. */
const DOTS = 0.45;

/** Where the picture is taken from, and how wide a dot of it is 1 m away (m). */
export type Seen = { eye: THREE.Vector3; dot: number };

/** @param distance How far away the nearest bit of it is (m). */
export function levelFor(levels: number[], distance: number, dot: number): number {
  let best = levels[0];
  for (const detail of levels) if (detail <= DOTS * dot * distance) best = detail;
  return best;
}

/** Shows each of these the way it has to be from here. Those without levels are left alone. Their places have to be up to date. */
export function chooseLevels(meshes: THREE.Object3D[], levels: number[], { eye, dot }: Seen) {
  const middle = new THREE.Vector3();
  for (const mesh of meshes) {
    if (!(mesh instanceof THREE.Mesh) || mesh.userData.detail === undefined) continue;
    const { center, radius } = mesh.geometry.boundingSphere!;
    const distance = middle.copy(center).applyMatrix4(mesh.matrixWorld).distanceTo(eye) - radius;
    mesh.visible = mesh.userData.detail === levelFor(levels, distance, dot);
  }
}
