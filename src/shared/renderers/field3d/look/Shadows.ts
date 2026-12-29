// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { ROUGH } from "../layers";

/**
 * Shadows come from the rough copies of everything (layers.ts). Three draws them together with a picture, of what that picture's camera
 * can see. So just while it draws them, the camera sees the rough copies instead of the fine ones.
 */
export default class Shadows {
  private plain: THREE.WebGLShadowMap["render"];

  /** @param without What doesn't cast any. */
  constructor(
    private renderer: THREE.WebGLRenderer,
    without: THREE.Object3D
  ) {
    const { shadowMap } = renderer;
    this.plain = shadowMap.render;
    shadowMap.render = (lights, scene, camera) => {
      const sees = camera.layers.mask;
      camera.layers.set(0);
      camera.layers.enable(ROUGH);
      without.visible = false;
      this.plain.call(shadowMap, lights, scene, camera);
      without.visible = true;
      camera.layers.mask = sees;
    };
  }

  /** They are drawn with the next picture. */
  draw() {
    this.renderer.shadowMap.needsUpdate = true;
  }

  dispose() {
    this.renderer.shadowMap.render = this.plain;
  }
}
