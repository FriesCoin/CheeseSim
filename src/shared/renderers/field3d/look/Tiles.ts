// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import type { GraphicsMode } from "../../../Preferences";
import { TILE_PITCH, TILE_X0, TILE_Y0, makeTileCanvas } from "../FtcFieldDetail";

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

/** The foam tiles: their grain and seams, and wear. Matte, like the real ones. For any mesh in the field's frame, flat at zero. */
export default class Tiles {
  private picture: THREE.CanvasTexture;
  private material: THREE.Material;

  /** @param lamps The world's uniforms: the lamps' light falls on the floor (null = there are none). */
  constructor(renderer: THREE.WebGLRenderer, mode: GraphicsMode, lamps: Record<string, THREE.IUniform> | null) {
    this.picture = new THREE.CanvasTexture(makeTileCanvas(mode === "low-power" ? 512 : 1024));
    this.picture.wrapS = this.picture.wrapT = THREE.RepeatWrapping;
    this.picture.colorSpace = THREE.SRGBColorSpace;
    this.picture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    this.material =
      mode === "low-power"
        ? new THREE.MeshPhongMaterial({ color: 0x8c8a90, specular: 0, side: THREE.DoubleSide })
        : new THREE.MeshStandardMaterial({ color: 0x9b9995, roughness: 1, side: THREE.DoubleSide });
    this.material.onBeforeCompile = (shader) => this.build(shader, lamps);
  }

  dress(mesh: THREE.Mesh) {
    if (mesh.material !== this.material) for (const old of [mesh.material].flat()) old.dispose();
    mesh.material = this.material;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.renderOrder = 800; // After what stands on it: only the part that shows has to be worked out
  }

  dispose() {
    this.picture.dispose();
    this.material.dispose();
  }

  private build(shader: THREE.WebGLProgramParametersWithUniforms, lamps: Record<string, THREE.IUniform> | null) {
    Object.assign(shader.uniforms, lamps ?? {}, { tilePicture: { value: this.picture } });
    const both = "varying vec3 vFloor;\nvarying float vFloorUp;";
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${both}`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFloor = position;\nvFloorUp = normal.z;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        ${both}
        uniform sampler2D tilePicture;
        ${WEAR_GLSL}`
      )
      .replace(
        "#include <map_fragment>",
        `vec2 tileAt = (vFloor.xy - vec2(${TILE_X0}, ${TILE_Y0})) / ${TILE_PITCH};
        vec3 tileLook = texture2D(tilePicture, tileAt).rgb;
        float tileFlat = smoothstep(0.6, 0.9, abs(vFloorUp));
        // Seams dip and grain sticks out: how steep it is, from how the picture changes
        const float TILE_DOT = ${(1 / 1024).toFixed(6)};
        vec2 tileSlope = vec2(
          texture2D(tilePicture, tileAt + vec2(TILE_DOT, 0.0)).g - texture2D(tilePicture, tileAt - vec2(TILE_DOT, 0.0)).g,
          texture2D(tilePicture, tileAt + vec2(0.0, TILE_DOT)).g - texture2D(tilePicture, tileAt - vec2(0.0, TILE_DOT)).g
        ) * tileFlat;
        diffuseColor.rgb *= tileLook * floorWear(vFloor.xy);`
      );
    if (lamps === null) return;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform mat3 normalMatrix;\nuniform vec2 show;\nuniform vec4 pulse;\nuniform vec3 pulseColor;"
      )
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, normalMatrix * normalize(vec3(-tileSlope * 0.55, 1.0)), tileFlat));"
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        // Foam doesn't shine
        reflectedLight.directSpecular = vec3(0.0);
        reflectedLight.indirectSpecular = vec3(0.0);
        // Light from the strips along the walls: each end in its alliance's color
        vec2 stripFrom = 1.905 - abs(vFloor.xy);
        vec3 stripEnd = (vFloor.x < 0.0 ? vec3(1.0, 0.045, 0.035) * (1.0 + show.x) : vec3(0.03, 0.18, 1.0) * (1.0 + show.y)) / (0.035 + stripFrom.x * stripFrom.x);
        vec3 stripSide = vec3(1.0, 0.55, 0.15) / (0.035 + stripFrom.y * stripFrom.y);
        reflectedLight.directDiffuse += diffuseColor.rgb * (stripEnd + stripSide * 0.4) * 0.020 * tileFlat;
        // A wave of light runs out from under a HIVE that tipped
        float pulseAt = (length(vFloor.xy - pulse.xy) - pulse.z) / (0.05 + 0.09 * pulse.z);
        reflectedLight.directDiffuse += pulseColor * (exp(-pulseAt * pulseAt) + 0.25 * exp(-abs(pulseAt) * 0.8)) * pulse.w * (0.4 + tileLook) * tileFlat;`
      );
  }
}
