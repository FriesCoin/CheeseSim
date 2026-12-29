// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";

/** The mirror picture's size, as a share of the window's (in CSS pixels). It is blurred anyway. */
const SHARE = { standard: 0.5, cinematic: 0.75 };
/** On a computer that can't keep up it is drawn every 2nd frame, then every 3rd and 4th. It is never taken away. */
const MOST_FRAMES = 4;
const SLOW_MS = 25;
const PATIENCE_MS = 800;
/** A longer gap is a pause, not a slow frame. */
const PAUSE_MS = 250;
/** What FieldLook hides when it is between the camera and the field: it is still in the mirror. */
export const SURROUND_SIDE = "surround side";
/** Beyond the walls nothing is reflected in the tiles. */
const HIGHEST = 0.001; // m above the tiles: what is lower than this isn't in the picture

const FRAGMENT = `
  {
    vec3 mirrorView = normalize(vViewPosition);
    float mirrorFlat = 1.0 - clamp(abs(dot(normalize(vNormal), mirrorView)), 0.0, 1.0);
    vec2 mirrorAt = vMirror.xy / vMirror.w;
    vec2 mirrorStep = vec2(0.0016, 0.0042);
    vec4 mirrored = vec4(0.0);
    for (int i = -1; i <= 1; i++)
      for (int j = -1; j <= 1; j++)
        mirrored += textureLod(mirrorPicture, mirrorAt + vec2(float(i), float(j)) * mirrorStep, 1.0) / 9.0;
    // Smooth foam shines a little when looked at from above, and a lot along the floor
    float mirrorShine = mix(0.12, 0.62, pow(mirrorFlat, 2.0)) * mirrorStrength;
    outgoingLight = outgoingLight * (1.0 - mirrorShine * mirrored.a) + mirrored.rgb * mirrorShine;
  }
  #include <opaque_fragment>`;

/**
 * Soft reflections in the floor tiles: the field is drawn once more from below the floor, small, and the tiles show that
 * picture blurred.
 */
export default class FloorMirror {
  private target: THREE.WebGLRenderTarget;
  private camera = new THREE.PerspectiveCamera();
  private matrix = new THREE.Matrix4();
  /** From the field to the picture, when that was drawn. */
  private drawn = new THREE.Matrix4();
  private frame = 0;
  private every = 1;
  private lastTime = 0;
  private slowFor = 0;
  /** What we made of a material. Someone who dresses the tiles later puts their own in its place. */
  private ours = new WeakMap<THREE.Material, THREE.Material["onBeforeCompile"]>();
  private tiles: THREE.Mesh[] = [];
  private uniforms;

  constructor(
    private mode: "standard" | "cinematic",
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    /** Z up, the tiles at zero. */
    private zUp: THREE.Object3D
  ) {
    // 8 bits on purpose: a glint on metal can be a thousand times brighter than white, and would flash when blurred
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.UnsignedByteType,
      colorSpace: THREE.SRGBColorSpace,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      samples: mode === "cinematic" ? 4 : 0
    });
    this.uniforms = {
      mirrorPicture: { value: this.target.texture },
      mirrorMatrix: { value: this.matrix },
      mirrorStrength: { value: 0 }
    };
  }

  /** Finds the tiles, which may have just loaded. */
  private findTiles() {
    this.tiles = [];
    this.scene.traverse((mesh) => {
      if (!(mesh instanceof THREE.Mesh) || mesh.name !== "carpet") return;
      this.tiles.push(mesh);
      const material = mesh.material as THREE.Material;
      if (this.ours.get(material) === material.onBeforeCompile) return;
      const before = material.onBeforeCompile;
      material.onBeforeCompile = (shader, renderer) => {
        before.call(material, shader, renderer);
        Object.assign(shader.uniforms, this.uniforms);
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nuniform mat4 mirrorMatrix;\nvarying vec4 vMirror;")
          .replace(
            "#include <project_vertex>",
            "#include <project_vertex>\nvMirror = mirrorMatrix * modelMatrix * vec4(transformed, 1.0);"
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            "#include <common>",
            "#include <common>\nuniform sampler2D mirrorPicture;\nuniform float mirrorStrength;\nvarying vec4 vMirror;"
          )
          .replace("#include <opaque_fragment>", FRAGMENT);
      };
      this.ours.set(material, material.onBeforeCompile);
      material.customProgramCacheKey = () => "mirror" + before.toString();
      material.needsUpdate = true;
    });
  }

  /** Is it time for a new picture? */
  private isDue(): boolean {
    const now = performance.now();
    const gap = now - this.lastTime;
    this.lastTime = now;
    if (gap > SLOW_MS && gap < PAUSE_MS) this.slowFor += gap;
    else this.slowFor = Math.max(0, this.slowFor - gap);
    if (this.slowFor > PATIENCE_MS && this.every < MOST_FRAMES) {
      this.every++;
      this.slowFor = 0;
    }
    // After a pause the last one may be of something else
    return gap >= PAUSE_MS || this.frame++ % this.every === 0;
  }

  /**
   * Takes the picture for this frame.
   * @param hidden What isn't in the picture.
   * @returns Whether it drew one.
   */
  update(eye: THREE.PerspectiveCamera, hidden: THREE.Object3D[]): boolean {
    this.findTiles();
    this.scene.updateMatrixWorld();
    eye.updateMatrixWorld();
    const up = new THREE.Vector3(0, 0, 1).transformDirection(this.zUp.matrixWorld);
    const floor = new THREE.Plane().setFromNormalAndCoplanarPoint(
      up,
      new THREE.Vector3(0, 0, HIGHEST).applyMatrix4(this.zUp.matrixWorld)
    );
    const at = new THREE.Vector3().setFromMatrixPosition(eye.matrixWorld);
    const height = floor.distanceToPoint(at);
    if (height < 0 || this.tiles.length === 0) {
      this.uniforms.mirrorStrength.value = 0;
      return false;
    }
    this.uniforms.mirrorStrength.value = 1;

    const size = new THREE.Vector2(this.renderer.domElement.clientWidth, this.renderer.domElement.clientHeight);
    size.multiplyScalar(SHARE[this.mode]).ceil().max(new THREE.Vector2(1, 1));
    const resized = size.x !== this.target.width || size.y !== this.target.height;
    const fieldNow = this.zUp.matrixWorld;
    if (!this.isDue() && !resized) {
      // The last picture is still good, and stays where it belongs on the floor
      this.matrix.copy(this.drawn).multiply(fieldNow.clone().invert());
      return false;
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

    const background = this.scene.background;
    const clearAlpha = this.renderer.getClearAlpha();
    const away = [...this.tiles, ...hidden].filter((object) => object.visible);
    const back: THREE.Object3D[] = [];
    this.zUp.traverse((object) => {
      if (object.name === SURROUND_SIDE && !object.visible) back.push(object);
      // The glare on clear plastic, mirrored again, would be a pale patch that slides over the floor
      if (object.name === "transparent" && object.visible) away.push(object);
    });
    away.forEach((object) => (object.visible = false));
    back.forEach((object) => (object.visible = true));
    this.scene.background = null;
    this.renderer.setClearAlpha(0);
    this.renderer.setRenderTarget(this.target);
    this.renderer.clear();
    this.renderer.render(this.scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.setClearAlpha(clearAlpha);
    this.scene.background = background;
    away.forEach((object) => (object.visible = true));
    back.forEach((object) => (object.visible = false));
    return true;
  }
}
