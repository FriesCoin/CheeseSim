// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The sim's look on top of the plain field: a warm key light with real shadows, a cool one from behind, textured foam tiles,
 * and strings of lights around the field that glow on what is near them.
 *
 *  - standard: everything.
 *  - cinematic: the lights and the surround (its materials and floor are already made for it).
 *  - low-power: nothing.
 */

import * as THREE from "three";
import type { GraphicsMode as Mode } from "../../../Preferences";
import { makeTileCanvas } from "../FtcFieldDetail";
import { LIGHT_DIR } from "../MoonArena";
import Surround from "./surround";

/** From the same side as the moon's light, but higher up so shadows stay near what casts them. */
const SUN = new THREE.Vector3(LIGHT_DIR.x, LIGHT_DIR.y, LIGHT_DIR.z * 1.7).normalize();
const SHADOW_REACH = 3.4; // m from the field's center
/** The tile grid, as in FtcFieldDetail (m). */
const TILE_PITCH = 0.5969;
const TILE_X0 = -0.6072452;
const TILE_Y0 = 0.0102923;
/** Redraw shadows every frame, then every 2nd and 4th, as frames get slower. */
const SHADOW_STEPS = [1, 2, 4];
const SLOW_FRAME_MS = 26;

type Stage = {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  camera: THREE.Camera;
  zUp: THREE.Group;
  /** The field being shown, e.g. "FTC:BioBuzz Sim Field". */
  fieldId: () => string;
};

/** Scuffs, dust and tire marks over the whole floor, in field meters, so the tiles don't all look the same. */
const WEAR_GLSL = `
  float wearHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float wearNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(wearHash(i), wearHash(i + vec2(1, 0)), f.x), mix(wearHash(i + vec2(0, 1)), wearHash(i + vec2(1, 1)), f.x), f.y);
  }
  float floorWear(vec2 p) {
    float broad = wearNoise(p * 1.7) * 0.6 + wearNoise(p * 5.3 + 9.0) * 0.4;
    float ring = abs(length(p - vec2(0.55, -0.5)) - 0.72 - 0.05 * wearNoise(p * 3.0));
    float ring2 = abs(length(p + vec2(0.7, -0.62)) - 0.5 - 0.06 * wearNoise(p * 2.0 + 4.0));
    float marks = (1.0 - smoothstep(0.004, 0.022, min(ring, ring2))) * smoothstep(0.45, 0.75, wearNoise(p * 4.0 + 2.0));
    float tile = wearHash(floor((p - vec2(${TILE_X0}, ${TILE_Y0})) / ${TILE_PITCH}));
    return (0.86 + 0.24 * broad + 0.07 * (tile - 0.5)) * (1.0 - 0.3 * marks);
  }
`;

export default class FieldLook {
  private seen = new WeakSet<THREE.Object3D>();
  private satins = new WeakMap<THREE.Material, THREE.Material>();
  private tile: THREE.CanvasTexture | null = null;
  private frame = 0;
  private step = 0;
  private lastTime = 0;
  private slowness = 0;
  private surround: Surround | null = null;

  constructor(
    private mode: Mode,
    private stage: Stage
  ) {
    if (mode === "low-power") return;
    const { zUp } = stage;
    const cinematic = mode === "cinematic";
    this.surround = new Surround((options) => {
      if (!cinematic) return new THREE.MeshPhongMaterial({ specular: 0x1a1420, shininess: 18, ...options });
      return new THREE.MeshStandardMaterial({ roughness: 0.8, ...options } as THREE.MeshStandardMaterialParameters);
    });
    zUp.add(this.surround.group);
    // The moon draws itself (MoonArena), so shadows that fall next to the field need something to land on
    const shade = new THREE.Mesh(
      new THREE.PlaneGeometry(SHADOW_REACH * 2, SHADOW_REACH * 2),
      new THREE.ShadowMaterial({ color: 0x1d0f33, opacity: 0.42, depthWrite: false })
    );
    shade.position.z = -0.024;
    shade.receiveShadow = true;
    zUp.add(shade);
    this.addLights(cinematic);
  }

  private addLights(cinematic: boolean) {
    const { scene, renderer, zUp } = this.stage;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = cinematic;
    // Cinematic's film look takes more light to get as bright
    const strength = cinematic ? 2 : 1;
    // Lilac from the sky, warm from the floor
    scene.traverse((object) => {
      if (!(object instanceof THREE.HemisphereLight)) return;
      object.color.set(0xe9deff);
      object.groundColor.set(0x7a5f74);
      object.position.set(0, 1, 0);
      object.intensity = 0.6 * strength;
    });
    const sun = new THREE.DirectionalLight(0xffdfb8, 3.1 * strength);
    sun.position.copy(SUN).multiplyScalar(8);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(cinematic ? 4096 : 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.012;
    sun.shadow.radius = 2.5;
    const view = sun.shadow.camera;
    view.left = view.bottom = -SHADOW_REACH;
    view.right = view.top = SHADOW_REACH;
    view.near = 1;
    view.far = 16;
    // From behind, so edges stand out from the dark sky
    const rim = new THREE.DirectionalLight(0x8f78ff, 1.1 * strength);
    rim.position.set(-SUN.x, -SUN.y, 0.45).multiplyScalar(8);
    zUp.add(sun, sun.target, rim, rim.target);
    // The strings of bulbs, as one glow on each side
    for (const [x, y] of [
      [0, -3.2],
      [0, 3.2],
      [-3.4, 0],
      [3.4, 0]
    ]) {
      const glow = new THREE.PointLight(0xffb866, 1.8 * strength, 5);
      glow.position.set(x, y, 1.9);
      zUp.add(glow);
    }
  }

  /** Call before each frame: dresses anything that has just loaded and keeps shadows affordable. */
  update() {
    const { scene, renderer, camera } = this.stage;
    if (this.surround !== null) {
      this.surround.group.visible = this.isSeasonField();
      this.surround.update(camera);
    }
    if (this.mode !== "standard") return;
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || this.seen.has(object)) return;
      this.seen.add(object);
      this.dress(object);
    });

    const now = performance.now();
    const gap = now - this.lastTime;
    this.lastTime = now;
    if (gap < 200) this.slowness = this.slowness * 0.97 + (gap > SLOW_FRAME_MS ? 1 : 0) * 0.03;
    if (this.slowness > 0.8 && this.step < SHADOW_STEPS.length - 1) {
      this.step++;
      this.slowness = 0;
    }
    if (this.frame++ % SHADOW_STEPS[this.step] === 0) renderer.shadowMap.needsUpdate = true;
  }

  /** An FTC field is loaded (the lights and foam tiles are its size). */
  private isSeasonField(): boolean {
    return this.stage.fieldId().startsWith("FTC:");
  }

  private dress(mesh: THREE.Mesh) {
    const material = mesh.material;
    if (Array.isArray(material) || !(material instanceof THREE.MeshPhongMaterial)) return;
    if (mesh.name === "carpet") {
      mesh.receiveShadow = true;
      if (this.isSeasonField()) this.dressFloor(mesh, material);
      return;
    }
    const late = mesh.name === "sign" || mesh.name.startsWith("aprilTag"); // Their pictures come later
    if (material.opacity < 0.5 || late) {
      material.specular.set(0x46404a);
      material.shininess = 42;
      // Clear plastic lets the light through
      mesh.castShadow = mesh.receiveShadow = late;
      return;
    }
    mesh.material = this.satin(material);
    // Instanced meshes (robots, balls) already know if they cast: their flat overlays must not
    if (mesh instanceof THREE.InstancedMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  }

  /** Molded plastic and coated metal: the same colors, with the surroundings faintly in it. */
  private satin(plain: THREE.MeshPhongMaterial): THREE.Material {
    let satin = this.satins.get(plain);
    if (satin === undefined) {
      satin = new THREE.MeshStandardMaterial({
        color: plain.color,
        map: plain.map,
        vertexColors: plain.vertexColors,
        side: plain.side,
        transparent: plain.transparent,
        opacity: plain.opacity,
        alphaTest: plain.alphaTest,
        depthWrite: plain.depthWrite,
        roughness: 0.36,
        metalness: 0.08
      });
      this.satins.set(plain, satin);
      // Robots and balls share one material among many meshes, and dispose of the one they know
      plain.addEventListener("dispose", () => satin!.dispose());
    }
    return satin;
  }

  private dressFloor(mesh: THREE.Mesh, material: THREE.MeshPhongMaterial) {
    const position = mesh.geometry.getAttribute("position");
    if (position === undefined) return;
    const uv = new Float32Array(position.count * 2);
    for (let i = 0; i < position.count; i++) {
      uv[i * 2] = (position.getX(i) - TILE_X0) / TILE_PITCH;
      uv[i * 2 + 1] = (position.getY(i) - TILE_Y0) / TILE_PITCH;
    }
    mesh.geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    if (this.tile === null) {
      this.tile = new THREE.CanvasTexture(makeTileCanvas());
      this.tile.wrapS = this.tile.wrapT = THREE.RepeatWrapping;
      this.tile.colorSpace = THREE.SRGBColorSpace;
      this.tile.anisotropy = this.stage.renderer.capabilities.getMaxAnisotropy();
    }
    material.map = this.tile;
    // The texture darkens the tiles' own gray (FIRST's model has that in its vertices)
    material.color.setScalar(material.vertexColors ? 1.25 : 0.42);
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vFloor;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFloor = position.xy;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vFloor;" + WEAR_GLSL)
        .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb *= floorWear(vFloor);");
    };
    material.needsUpdate = true;
  }
}
