// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { Alliance, HIVE_SHAPE, hiveAngleFor } from "../../../physics/GamePresets";

const LABELS = { red: /^am-5853.*Red Hive/i, blue: /^am-5853.*Blue Hive/i };

function find(root: THREE.Object3D, label: RegExp): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((node) => {
    // GLTFLoader changes names that have spaces or colons in them, and keeps the original here
    if (found === null && label.test(String(node.userData.name ?? node.name))) found = node;
  });
  return found;
}

/**
 * Takes the two HIVEs out of FIRST's field model, so the sim can tip them. They come back level, with their pivot at the
 * origin (X across, Y along the bar), which is how the sim places them. A HIVE that isn't in the model is left out.
 *
 * @param scene The field as it was loaded, before it is turned.
 * @param turn From the model's frame to the field's.
 */
export default function takeOutHives(
  scene: THREE.Object3D,
  turn: THREE.Matrix4
): Partial<Record<Alliance, THREE.Object3D>> {
  scene.updateMatrixWorld(true);
  const hives: Partial<Record<Alliance, THREE.Object3D>> = {};
  for (const alliance of ["red", "blue"] as const) {
    const node = find(scene, LABELS[alliance]);
    if (node === null) continue;
    const inField = turn.clone().multiply(node.matrixWorld);
    const height = (cell: RegExp) => {
      const part = find(node, cell);
      return part === null ? 0 : new THREE.Box3().setFromObject(part).applyMatrix4(turn).max.z;
    };
    // The scoring side is the one away from the audience
    const angle = hiveAngleFor(height(/Cell \(Scoring\)/i) > height(/Cell \(Audience\)/i) ? "rear" : "audience");
    const { pivotX, pivotHeight } = HIVE_SHAPE;
    const placed = new THREE.Matrix4()
      .makeTranslation(alliance === "red" ? -pivotX : pivotX, 0, pivotHeight)
      .multiply(new THREE.Matrix4().makeRotationX(angle));
    node.removeFromParent();
    node.matrixAutoUpdate = false;
    node.matrix.copy(placed.invert().multiply(inField));
    hives[alliance] = new THREE.Group().add(node);
    hives[alliance].updateMatrixWorld(true);
  }
  return hives;
}
