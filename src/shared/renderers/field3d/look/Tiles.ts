// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import type { GraphicsMode } from "../../../Preferences";
import { TILE_PITCH, TILE_X0, TILE_Y0, makeTileCanvas } from "../FtcFieldDetail";
import { draw } from "../world/Ground";

/** The picture of the wear is this large (m), with room for the walls, and this many dots wide. It holds half of what it says. */
const WEAR_SIZE = 3.8;
const WEAR_DOTS = 1024;
/** Scuffs, dust and tire marks over the whole floor, in field meters, so the tiles don't all look the same. Worked out once. */
const WEAR = `
  varying vec2 at;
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
  void main() { gl_FragColor = vec4(vec3(floorWear((at - 0.5) * ${WEAR_SIZE.toFixed(1)}) * 0.5), 1.0); }
`;

/** Seams dip and grain sticks out: how steep it is there, from how the picture changes. 0.5 = level. Worked out once too. */
const SLOPE = `
  varying vec2 at;
  uniform sampler2D tile;
  uniform float texel;
  void main() {
    vec2 slope = vec2(
      texture2D(tile, at + vec2(texel, 0.0)).g - texture2D(tile, at - vec2(texel, 0.0)).g,
      texture2D(tile, at + vec2(0.0, texel)).g - texture2D(tile, at - vec2(0.0, texel)).g
    );
    gl_FragColor = vec4(0.5 + 0.5 * slope, 0.0, 1.0);
  }
`;

/** The foam's pebbles repeat after this much floor (m). */
const FOAM_SIZE = 0.16;
/** One square of foam that repeats: red and green = how steep it is (0.5 = level), blue = how high. Worked out once too. */
const FOAM = `
  varying vec2 at;
  float foamHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float foamNoise(vec2 p, float cells) {
    vec2 i = floor(p * cells), f = fract(p * cells);
    f = f * f * (3.0 - 2.0 * f);
    float a = foamHash(mod(i, cells)), b = foamHash(mod(i + vec2(1, 0), cells));
    float c = foamHash(mod(i + vec2(0, 1), cells)), d = foamHash(mod(i + vec2(1, 1), cells));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float foamHigh(vec2 p) {
    return 0.65 * foamNoise(p, 48.0) + 0.35 * foamNoise(p, 128.0);
  }
  void main() {
    float texel = 1.0 / 512.0;
    vec2 slope = vec2(
      foamHigh(at + vec2(texel, 0.0)) - foamHigh(at - vec2(texel, 0.0)),
      foamHigh(at + vec2(0.0, texel)) - foamHigh(at - vec2(0.0, texel))
    );
    gl_FragColor = vec4(0.5 + 1.5 * slope, foamHigh(at), 1.0);
  }
`;

/** Foam doesn't shine, so nobody has to work out how much: the floor is a third of the picture. */
const MATTE = `
  void matteLight(const in IncidentLight lamp, const in vec3 facing, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
    reflectedLight.directDiffuse += max(dot(facing, lamp.direction), 0.0) * RECIPROCAL_PI * lamp.color * material.diffuseColor;
  }
  #undef RE_Direct
  #define RE_Direct(lamp, at, facing, toEye, coat, material, light) matteLight(lamp, facing, material, light)
  #define lampLight(lamp, facing, toEye, material, light) matteLight(lamp, facing, material, light)
`;
const MATTE_AROUND = `
  #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
    iblIrradiance += getIBLIrradiance( geometryNormal );
  #endif
`;

/** The foam tiles: their grain and seams, and wear. Matte, like the real ones. For any mesh in the field's frame, flat at zero. */
export default class Tiles {
  private picture: THREE.CanvasTexture;
  private wear: THREE.WebGLRenderTarget;
  private slope: THREE.WebGLRenderTarget | null = null;
  private foam: THREE.WebGLRenderTarget | null = null;
  private material: THREE.Material;

  /** @param lamps The world's uniforms: the lamps' light falls on the floor (null = there are none). */
  constructor(renderer: THREE.WebGLRenderer, mode: GraphicsMode, lamps: Record<string, THREE.IUniform> | null) {
    this.picture = new THREE.CanvasTexture(makeTileCanvas(mode === "low-power" ? 512 : 1024));
    this.picture.wrapS = this.picture.wrapT = THREE.RepeatWrapping;
    this.picture.colorSpace = THREE.SRGBColorSpace;
    this.picture.anisotropy = Math.min(mode === "low-power" ? 4 : 8, renderer.capabilities.getMaxAnisotropy());
    if (mode !== "low-power") {
      this.slope = draw(
        renderer,
        new THREE.WebGLRenderTarget(1024, 1024, {
          depthBuffer: false,
          generateMipmaps: true,
          minFilter: THREE.LinearMipmapLinearFilter,
          wrapS: THREE.RepeatWrapping,
          wrapT: THREE.RepeatWrapping,
          anisotropy: 4
        }),
        SLOPE,
        { tile: this.picture, texel: 1 / 1024 }
      );
      this.foam = draw(
        renderer,
        new THREE.WebGLRenderTarget(512, 512, {
          depthBuffer: false,
          generateMipmaps: true,
          minFilter: THREE.LinearMipmapLinearFilter,
          wrapS: THREE.RepeatWrapping,
          wrapT: THREE.RepeatWrapping,
          anisotropy: 8
        }),
        FOAM,
        {}
      );
    }
    this.wear = draw(
      renderer,
      new THREE.WebGLRenderTarget(WEAR_DOTS, WEAR_DOTS, {
        depthBuffer: false,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        anisotropy: 4
      }),
      WEAR,
      {}
    );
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
    this.wear.dispose();
    this.slope?.dispose();
    this.foam?.dispose();
    this.material.dispose();
  }

  private build(shader: THREE.WebGLProgramParametersWithUniforms, lamps: Record<string, THREE.IUniform> | null) {
    Object.assign(shader.uniforms, lamps ?? {}, {
      tilePicture: { value: this.picture },
      slopePicture: { value: this.slope?.texture ?? null },
      foamPicture: { value: this.foam?.texture ?? null },
      wearPicture: { value: this.wear.texture }
    });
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
        uniform sampler2D wearPicture;`
      )
      .replace(
        "#include <map_fragment>",
        `vec2 tileAt = (vFloor.xy - vec2(${TILE_X0}, ${TILE_Y0})) / ${TILE_PITCH};
        vec3 tileLook = texture2D(tilePicture, tileAt).rgb;
        float tileFlat = smoothstep(0.6, 0.9, abs(vFloorUp));
        diffuseColor.rgb *= tileLook * texture2D(wearPicture, vFloor.xy / ${WEAR_SIZE.toFixed(1)} + 0.5).r * 2.0;`
      );
    if (lamps === null) return;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <lights_physical_pars_fragment>", "#include <lights_physical_pars_fragment>" + MATTE)
      .replace("#include <lights_fragment_maps>", MATTE_AROUND)
      .replace(
        "#include <common>",
        "#include <common>\nuniform mat3 normalMatrix;\nuniform vec2 show;\nuniform sampler2D slopePicture;\nuniform sampler2D foamPicture;"
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        vec2 tileSlope = texture2D(slopePicture, tileAt).rg * 2.0 - 1.0;
        ${
          this.foam === null
            ? ""
            : `vec3 foam = texture2D(foamPicture, vFloor.xy / ${FOAM_SIZE}).rgb;
        tileSlope += (foam.rg * 2.0 - 1.0) * 0.8;
        // Hollows get less light, and the pebbles' tops are a little paler
        diffuseColor.rgb *= mix(1.0, 0.78 + 0.44 * foam.b, tileFlat);`
        }
        normal = normalize(mix(normal, normalMatrix * normalize(vec3(-tileSlope * 0.55, 1.0)), tileFlat));`
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        reflectedLight.indirectSpecular = vec3(0.0);
        // Light from the strips along the walls: each end in its alliance's color
        vec2 stripFrom = 1.905 - abs(vFloor.xy);
        vec3 stripEnd = (vFloor.x < 0.0 ? vec3(1.0, 0.045, 0.035) * (1.0 + show.x) : vec3(0.03, 0.18, 1.0) * (1.0 + show.y)) / (0.035 + stripFrom.x * stripFrom.x);
        vec3 stripSide = vec3(1.0, 0.55, 0.15) / (0.035 + stripFrom.y * stripFrom.y);
        reflectedLight.directDiffuse += diffuseColor.rgb * (stripEnd + stripSide * 0.4) * 0.020 * tileFlat;`
      );
  }
}
