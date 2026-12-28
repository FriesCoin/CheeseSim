// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import type { GraphicsMode } from "../../../Preferences";
import { rotation3dToQuaternion } from "../../../geometry";
import type { Field3dGhost } from "../../Field3dRenderer";
import ObjectManager from "../ObjectManager";

const COLOR = 0xb592f7;
const HEIGHT = 0.3;

/** Your best match, driving beside you: a see-through block the size of the robot, its nose pointing ahead. */
export default class GhostManager extends ObjectManager<Field3dGhost> {
  private group = new THREE.Group();
  private size = "";

  constructor(
    root: THREE.Object3D,
    materialSpecular: THREE.Color,
    materialShininess: number,
    mode: GraphicsMode,
    requestRender: () => void
  ) {
    super(root, materialSpecular, materialShininess, mode, requestRender);
    root.add(this.group);
  }

  private build({ length, width, ahead }: Field3dGhost["frame"]) {
    this.clear();
    const back = ahead - length / 2;
    const nose = Math.min(0.09, length / 4);
    const outline = new THREE.Shape();
    outline.moveTo(back, -width / 2);
    outline.lineTo(back + length - nose, -width / 2);
    outline.lineTo(back + length, 0);
    outline.lineTo(back + length - nose, width / 2);
    outline.lineTo(back, width / 2);
    outline.closePath();
    const body = new THREE.ExtrudeGeometry(outline, { depth: HEIGHT, bevelEnabled: false });
    this.group.add(
      new THREE.Mesh(
        body,
        new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, opacity: 0.2, depthWrite: false })
      ),
      new THREE.LineSegments(
        new THREE.EdgesGeometry(body),
        new THREE.LineBasicMaterial({ color: COLOR, transparent: true, opacity: 0.85 })
      )
    );
  }

  private clear() {
    for (const child of [...this.group.children] as (THREE.Mesh | THREE.LineSegments)[]) {
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
      this.group.remove(child);
    }
  }

  dispose(): void {
    this.clear();
    this.root.remove(this.group);
  }

  setObjectData({ frame, pose }: Field3dGhost): void {
    const size = Object.values(frame).join();
    if (size !== this.size) {
      this.size = size;
      this.build(frame);
    }
    this.group.position.set(...pose.translation);
    this.group.quaternion.copy(rotation3dToQuaternion(pose.rotation));
  }
}
