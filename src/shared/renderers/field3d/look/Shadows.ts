// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { ROUGH } from "../layers";

/**
 * Draws the shadows, from the rough copies of everything (layers.ts). Three draws them together with a picture, of what that
 * picture's camera can see. So this takes one that is a single dot large, looking away from everything.
 */
export default class Shadows {
  private camera = new THREE.OrthographicCamera(-0.001, 0.001, 0.001, -0.001, 0.001, 0.002);
  private target = new THREE.WebGLRenderTarget(1, 1);
  private plain = new THREE.MeshBasicMaterial();

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene
  ) {
    this.camera.layers.enable(ROUGH);
    this.camera.position.set(0, 5000, 0);
  }

  /** @param without What doesn't cast any. */
  draw(without: THREE.Object3D) {
    const { renderer, scene } = this;
    const before = renderer.getRenderTarget();
    without.visible = false;
    scene.overrideMaterial = this.plain;
    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(before);
    scene.overrideMaterial = null;
    without.visible = true;
  }

  dispose() {
    this.target.dispose();
    this.plain.dispose();
  }
}
