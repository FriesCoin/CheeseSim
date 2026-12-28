// Copyright (c) 2021-2026 Littleton Robotics
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import type { GraphicsMode } from "../../../Preferences";
import type { Field3dTrail } from "../../Field3dRenderer";
import ObjectManager from "../ObjectManager";

export default class TrajectoryManager extends ObjectManager<Field3dTrail> {
  private line: Line2;
  private length = 0;

  constructor(
    root: THREE.Object3D,
    materialSpecular: THREE.Color,
    materialShininess: number,
    mode: GraphicsMode,
    requestRender: () => void
  ) {
    super(root, materialSpecular, materialShininess, mode, requestRender);

    this.line = new Line2(
      new LineGeometry(),
      new LineMaterial({ color: 0xff8c00, linewidth: 6, resolution: this.resolution })
    );
    this.root.add(this.line);
  }

  dispose(): void {
    this.root.remove(this.line);
    this.line.geometry.dispose();
    this.line.material.dispose();
  }

  setResolution(resolution: THREE.Vector2) {
    super.setResolution(resolution);
    this.line.material.resolution = resolution;
  }

  setObjectData(object: Field3dTrail): void {
    if (object.poses.length <= 1) {
      this.line.visible = false;
    } else {
      this.line.visible = true;
      this.line.material.color = new THREE.Color(object.color);
      if (object.poses.length !== this.length) {
        this.line.geometry.dispose();
        this.line.geometry = new LineGeometry();
        this.length = object.poses.length;
      }
      this.line.geometry.setPositions(object.poses.flatMap((pose) => pose.translation));
      this.line.geometry.attributes.position.needsUpdate = true;
    }
  }
}
