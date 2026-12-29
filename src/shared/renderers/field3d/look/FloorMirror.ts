// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { ROUGH } from "../layers";
import { LAMP_SIDE } from "../world/Lamps";
import { squeezeInto } from "./film";

/** The mirror picture's size, as a share of the window's (in CSS pixels). It is blurred anyway. */
const SHARE = { standard: 0.5, cinematic: 0.75 };
/** Beyond the walls nothing is reflected in the tiles. What is lower than this isn't in the picture either (m above them). */
const HIGHEST = 0.001;

/**
 * Soft reflections in the floor tiles: the field is drawn once more from below the floor, small and from its rough copies, and
 * the tiles (Tiles.ts) show that picture blurred. The shadows are drawn along with it.
 */
export default class FloorMirror {
  private target: THREE.WebGLRenderTarget;
  private camera = new THREE.PerspectiveCamera();
  private matrix = new THREE.Matrix4();
  /** From the field to the picture, when that was drawn. */
  private drawn = new THREE.Matrix4();
  readonly uniforms;

  constructor(
    private mode: "standard" | "cinematic",
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    /** Z up, the tiles at zero. */
    private zUp: THREE.Object3D
  ) {
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      samples: mode === "cinematic" ? 4 : 0
    });
    squeezeInto(this.target); // The same shaders as the picture itself
    this.camera.layers.enable(ROUGH);
    this.uniforms = {
      mirrorPicture: { value: this.target.texture },
      mirrorMatrix: { value: this.matrix },
      mirrorStrength: { value: 0 }
    };
  }

  /**
   * Takes the picture for this frame.
   * @param hidden What isn't in the picture.
   * @param due False = the last one will do.
   */
  update(eye: THREE.PerspectiveCamera, hidden: THREE.Object3D[], due: boolean) {
    this.scene.updateMatrixWorld();
    eye.updateMatrixWorld();
    const up = new THREE.Vector3(0, 0, 1).transformDirection(this.zUp.matrixWorld);
    const floor = new THREE.Plane().setFromNormalAndCoplanarPoint(
      up,
      new THREE.Vector3(0, 0, HIGHEST).applyMatrix4(this.zUp.matrixWorld)
    );
    const at = new THREE.Vector3().setFromMatrixPosition(eye.matrixWorld);
    const above = floor.distanceToPoint(at) > 0;
    this.uniforms.mirrorStrength.value = above ? 1 : 0;

    const size = new THREE.Vector2(this.renderer.domElement.clientWidth, this.renderer.domElement.clientHeight);
    size.multiplyScalar(SHARE[this.mode]).ceil().max(new THREE.Vector2(1, 1));
    const resized = size.x !== this.target.width || size.y !== this.target.height;
    const fieldNow = this.zUp.matrixWorld;
    if (!due && !resized) {
      // The last picture is still good, and stays where it belongs on the floor
      this.matrix.copy(this.drawn).multiply(fieldNow.clone().invert());
      return;
    }
    if (resized) this.target.setSize(size.x, size.y);

    // The eye's mirror image, looking at the mirror image of what it looks at
    const mirror = (point: THREE.Vector3) => point.addScaledVector(up, -2 * floor.distanceToPoint(point));
    const turn = new THREE.Matrix4().extractRotation(eye.matrixWorld);
    const camera = this.camera;
    const target = mirror(new THREE.Vector3(0, 0, -1).applyMatrix4(turn).add(at));
    camera.up.set(0, 1, 0).applyMatrix4(turn);
    camera.up.addScaledVector(up, -2 * camera.up.dot(up));
    camera.position.copy(mirror(at.clone()));
    camera.lookAt(target);
    camera.updateMatrixWorld();
    camera.projectionMatrix.copy(eye.projectionMatrix);
    this.matrix
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse);

    this.drawn.copy(this.matrix).multiply(fieldNow);

    // Its near plane is the floor, so nothing below the tiles is in the way (Eric Lengyel, "Oblique View Frustum")
    const near = floor.clone().applyMatrix4(camera.matrixWorldInverse);
    const clip = new THREE.Vector4(near.normal.x, near.normal.y, near.normal.z, near.constant);
    const m = camera.projectionMatrix.elements;
    const corner = new THREE.Vector4(
      (Math.sign(clip.x) + m[8]) / m[0],
      (Math.sign(clip.y) + m[9]) / m[5],
      -1,
      (1 + m[10]) / m[14]
    );
    clip.multiplyScalar(2 / clip.dot(corner));
    [m[2], m[6], m[10], m[14]] = [clip.x, clip.y, clip.z + 1, clip.w];
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    const clearAlpha = this.renderer.getClearAlpha();
    const away = hidden.filter((object) => object.visible);
    const back: THREE.Object3D[] = [];
    this.scene.traverse((object) => {
      // A lamp you look past is still in the floor
      if (object.name === LAMP_SIDE && !object.visible) back.push(object);
      if (object.name === "carpet" && object.visible) away.push(object);
    });
    away.forEach((object) => (object.visible = false));
    back.forEach((object) => (object.visible = true));
    this.renderer.setClearAlpha(0);
    // Shadows come from the rough copies, which only this camera sees
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.setRenderTarget(this.target);
    this.renderer.clear();
    this.renderer.render(this.scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.setClearAlpha(clearAlpha);
    away.forEach((object) => (object.visible = true));
    back.forEach((object) => (object.visible = false));
  }
}
