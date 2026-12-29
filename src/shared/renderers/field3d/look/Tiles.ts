// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import type { GraphicsMode } from "../../../Preferences";
import { TILE_PITCH, TILE_X0, TILE_Y0, makeTileCanvas } from "../FtcFieldDetail";
import { HEAVEN_GLSL } from "../world/heaven";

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

/** What the tiles have in them: the field, and the sky over it. */
const REFLECTION = `
  {
    vec3 mirrorWay = normalize(vFloor - vFloorEye);
    // Foam isn't quite flat: what it mirrors is a little wavy
    vec2 mirrorWave = (vec2(wearNoise(vFloor.xy * 9.0), wearNoise(vFloor.xy * 9.0 + 40.0)) - 0.5) * 0.010 + tileSlope * 0.06;
    vec2 mirrorAt = vMirror.xy / vMirror.w + mirrorWave * vec2(0.5, 1.0);
    // Blurred, more so up and down: places on a spiral, that count for less farther out
    vec4 mirrored = vec4(0.0);
    float mirrorAll = 0.0;
    for (int i = 0; i < 11; i++) {
      float a = float(i) * 2.3999632, r = (float(i) + 0.5) / 11.0, w = exp(-2.2 * r);
      mirrored += textureLod(mirrorPicture, mirrorAt + vec2(cos(a) * 0.0050, sin(a) * 0.0150) * sqrt(r), 1.7) * w;
      mirrorAll += w;
    }
    mirrored /= mirrorAll;
    vec3 mirrorSky = heaven(vFloor, normalize(vec3(mirrorWay.xy + mirrorWave * 0.8, abs(mirrorWay.z) + 0.012)), 3.5);
    mirrored.a = clamp(mirrored.a, 0.0, 1.0);
    // (Its light is squeezed: film.ts)
    vec3 mirrorIn = mirrored.rgb / max(mirrored.a, 0.001);
    mirrorIn /= max(1.0 - max(mirrorIn.r, max(mirrorIn.g, mirrorIn.b)), 0.03);
    vec3 mirrorLight = mix(mirrorSky, mirrorIn, mirrored.a);
    // Smooth foam shines a little when looked at from above, and a lot along the floor
    float mirrorShine = mix(0.07, 0.56, pow(1.0 - clamp(abs(mirrorWay.z), 0.0, 1.0), 2.5)) * mirrorStrength * tileFlat;
    outgoingLight = outgoingLight * (1.0 - mirrorShine) + mirrorLight * mirrorShine;
  }
  #include <opaque_fragment>`;

/** The foam tiles: their grain and seams, wear, and soft reflections. For any mesh in the field's frame, flat at zero. */
export default class Tiles {
  private picture: THREE.CanvasTexture;
  private material: THREE.Material;

  /** @param mirror The uniforms of FloorMirror and heaven (null = no reflections). */
  constructor(renderer: THREE.WebGLRenderer, mode: GraphicsMode, mirror: Record<string, THREE.IUniform> | null) {
    this.picture = new THREE.CanvasTexture(makeTileCanvas(mode === "low-power" ? 512 : 1024));
    this.picture.wrapS = this.picture.wrapT = THREE.RepeatWrapping;
    this.picture.colorSpace = THREE.SRGBColorSpace;
    this.picture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    this.material =
      mode === "low-power"
        ? new THREE.MeshPhongMaterial({ color: 0x8c8a90, specular: 0, side: THREE.DoubleSide })
        : new THREE.MeshStandardMaterial({ color: 0xacaaa4, roughness: 0.72, side: THREE.DoubleSide });
    this.material.onBeforeCompile = (shader) => this.build(shader, mirror);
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

  private build(shader: THREE.WebGLProgramParametersWithUniforms, mirror: Record<string, THREE.IUniform> | null) {
    Object.assign(shader.uniforms, mirror ?? {}, { tilePicture: { value: this.picture } });
    const reflects = mirror !== null;
    const both = `
      varying vec3 vFloor;
      varying float vFloorUp;
      ${reflects ? "varying vec3 vFloorEye;\nvarying vec4 vMirror;" : ""}`;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${both}\n${reflects ? "uniform mat4 mirrorMatrix;" : ""}`)
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vFloor = position;
        vFloorUp = normal.z;
        ${
          reflects
            ? "vFloorEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;\nvMirror = mirrorMatrix * modelMatrix * vec4(position, 1.0);"
            : ""
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>${both}
        uniform sampler2D tilePicture;
        ${
          reflects
            ? "uniform sampler2D mirrorPicture;\nuniform float mirrorStrength;\nuniform vec4 pulse;\nuniform vec3 pulseColor;"
            : ""
        }
        ${WEAR_GLSL}
        ${reflects ? HEAVEN_GLSL : ""}`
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
    if (!reflects) return;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform mat3 normalMatrix;")
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, normalMatrix * normalize(vec3(-tileSlope * 0.55, 1.0)), tileFlat));"
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        // The picture in the mirror has all of this in it already
        reflectedLight.indirectSpecular *= 1.0 - tileFlat;
        // Light from the strips along the walls: each end in its alliance's color
        vec2 stripFrom = 1.905 - abs(vFloor.xy);
        vec3 stripEnd = (vFloor.x < 0.0 ? vec3(1.0, 0.045, 0.035) * (1.0 + show.x) : vec3(0.03, 0.18, 1.0) * (1.0 + show.y)) / (0.035 + stripFrom.x * stripFrom.x);
        vec3 stripSide = vec3(1.0, 0.55, 0.15) / (0.035 + stripFrom.y * stripFrom.y);
        reflectedLight.directDiffuse += diffuseColor.rgb * (stripEnd + stripSide * 0.4) * 0.020 * tileFlat;
        // A wave of light runs out from under a HIVE that tipped
        float pulseAt = (length(vFloor.xy - pulse.xy) - pulse.z) / (0.05 + 0.09 * pulse.z);
        reflectedLight.directDiffuse += pulseColor * (exp(-pulseAt * pulseAt) + 0.25 * exp(-abs(pulseAt) * 0.8)) * pulse.w * (0.4 + tileLook) * tileFlat;`
      )
      .replace("#include <opaque_fragment>", REFLECTION);
  }
}
