// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** What the robot stands on behind the main menu: a wheel of cheese, out in space. */

import * as THREE from "three";
import type { GraphicsMode } from "../../Preferences";

export default class MenuStage {
  /** Field frame (z up, meters): the robot stands at 0, 0 on its top, which is at z = 0. */
  readonly group = new THREE.Group();
  private wheel: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>;

  constructor(_mode: GraphicsMode) {
    this.wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 0.22, 96),
      new THREE.MeshStandardMaterial({ color: 0xffc23a, roughness: 0.55 })
    );
    this.wheel.geometry.rotateX(Math.PI / 2).translate(0, 0, -0.11);
    this.wheel.castShadow = this.wheel.receiveShadow = true;
    this.group.add(this.wheel);
  }

  /** @param turn How far the robot has turned (rad): the wheel turns with it, what floats around it doesn't. */
  update(_seconds: number, turn: number) {
    this.wheel.rotation.z = turn;
  }

  dispose() {
    this.wheel.geometry.dispose();
    this.wheel.material.dispose();
  }
}
