// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import type { GraphicsMode } from "../../../Preferences";
import { TILE_OUTLINE } from "../tileOutline";
import { SEAM_REACH, TILE_PITCH, TILE_X0, TILE_Y0, foamGrain, seamDistances } from "./tilePictures";

/** From the middle of FIRST's field to its walls (m). */
const INSIDE = 1.7935;
/** Dots across the picture of one tile. */
const SEAM_DOTS = 1024;
/** The square of foam skin that repeats (m), and its pebbles across. */
const GRAIN_WIDE = 0.11;
const GRAIN_CELLS = 42;

const LOOK_GLSL = `
  varying vec3 vFloor;
  varying float vFloorUp;
  /** red: how far the nearest seam is. green: how much of here is seam. blue: whose tab this is. */
  uniform sampler2D tileSeams;
  uniform sampler2D tileGrain;

  float tileHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float tileNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(tileHash(i), tileHash(i + vec2(1, 0)), f.x), mix(tileHash(i + vec2(0, 1)), tileHash(i + vec2(1, 1)), f.x), f.y);
  }
  vec3 plainLight(vec3 light, float most) {
    return mix(light, dot(light, vec3(0.30, 0.55, 0.15)) * vec3(0.965, 1.012, 1.045), most);
  }
  /** Where wheels turned on the spot: a few thin arcs, worn through here and there. */
  float scuffs(vec2 p) {
    float a = abs(length(p - vec2(0.55, -0.50)) - 0.72), b = abs(length(p + vec2(0.70, -0.62)) - 0.50);
    float c = abs(length(p - vec2(-0.95, -0.85)) - 0.33), d = abs(length(p - vec2(1.05, 0.70)) - 0.41);
    float nearest = min(min(a, b), min(c, d));
    if (nearest > 0.012) return 0.0;
    return (1.0 - smoothstep(0.003, 0.012, nearest)) * smoothstep(0.50, 0.72, tileNoise(p * 5.0 + 2.0)) * (0.5 + 0.5 * tileNoise(p * 60.0));
  }
`;

const FOAM_GLSL = `
  vec2 tileAt = (vFloor.xy - vec2(${TILE_X0}, ${TILE_Y0})) / ${TILE_PITCH};
  float tileFlat = smoothstep(0.6, 0.9, abs(vFloorUp));
  // How much of the floor one pixel shows (m)
  float tileDot = max(length(dFdx(vFloor.xy)), length(dFdy(vFloor.xy)));
  vec2 seam = texture2D(tileSeams, tileAt).rg;
  seam.r *= ${SEAM_REACH};
  // Up close the seam is a narrow gap between two rounded edges. From far away it is only a little darker there
  float seamFar = smoothstep(0.0011, 0.0042, tileDot);
  float gap = 1.0 - smoothstep(0.0009 - 0.4 * tileDot, 0.0016 + 0.6 * tileDot, seam.r);
  gap = mix(gap * 0.90, seam.g * 0.46, seamFar);
  float tileEdge = (1.0 - smoothstep(0.0010, 0.0062, seam.r)) * (1.0 - seamFar);
  // Each tile is from another batch. A tab has the color of the tile it is part of
  float owner = floor(textureLod(tileSeams, tileAt, 0.0).b * 3.0 + 0.5);
  vec2 tileId = floor(tileAt) + vec2(-mod(owner, 2.0), floor(owner * 0.5));
  float batch = tileHash(tileId + 7.0);
  vec4 grain = texture2D(tileGrain, vFloor.xy / ${GRAIN_WIDE.toFixed(3)});
  vec3 foam = vec3(1.0 + 0.13 * (batch - 0.5)) + vec3(0.018, 0.0, -0.018) * (tileHash(tileId + 19.0) - 0.5);
  foam *= 0.94 + 0.10 * tileNoise(vFloor.xy * 2.3 + batch * 9.0) + 0.05 * (tileNoise(vFloor.xy * 23.0) - 0.5);
  foam *= 0.70 + 0.40 * grain.b;
  // Worn along the edges, and light doesn't get down there
  foam *= 1.0 + 0.16 * tileEdge - 0.20 * exp(-seam.r * 170.0);
  foam *= (1.0 - gap) * (1.0 - 0.13 * scuffs(vFloor.xy));
  diffuseColor.rgb *= mix(vec3(0.55), foam, tileFlat);
`;

const BUMPS_GLSL = `
  #include <normal_fragment_maps>
  if (tileFlat > 0.0) {
    vec2 tilt = (grain.rg * 2.0 - 1.0) * 0.62;
    if (tileEdge > 0.0) {
      const vec2 aside = vec2(${(1.5 / SEAM_DOTS).toFixed(6)}, 0.0);
      float lod = max(log2(tileDot * ${(SEAM_DOTS / TILE_PITCH).toFixed(1)}), 0.0);
      tilt += tileEdge * ${(0.75 * SEAM_REACH * (SEAM_DOTS / (2 * 1.5 * TILE_PITCH))).toFixed(4)} * vec2(
        textureLod(tileSeams, tileAt - aside.xy, lod).r - textureLod(tileSeams, tileAt + aside.xy, lod).r,
        textureLod(tileSeams, tileAt - aside.yx, lod).r - textureLod(tileSeams, tileAt + aside.yx, lod).r
      );
    }
    normal = normalize(mix(normal, normalMatrix * normalize(vec3(tilt, 1.0)), tileFlat));
  }
`;

const LIT_GLSL = `
  #include <lights_fragment_end>
  // Foam doesn't shine
  reflectedLight.directSpecular = vec3(0.0);
  reflectedLight.indirectSpecular = vec3(0.0);
  // The golden sun and the violet sky would make gray foam pink: most of their light counts by its brightness alone
  reflectedLight.directDiffuse = plainLight(reflectedLight.directDiffuse, 0.80);
  reflectedLight.indirectDiffuse = plainLight(reflectedLight.indirectDiffuse, 0.72);
  // The lamps on the masts all point at the middle
  float pool = mix(0.62, 1.52, exp(-dot(vFloor.xy, vFloor.xy) / 2.9));
  reflectedLight.directDiffuse *= pool;
  reflectedLight.indirectDiffuse *= pool;
`;

const LAMPS_GLSL = `
  uniform mat3 normalMatrix;
  uniform vec2 show;
  uniform vec4 pulse;
  uniform vec3 pulseColor;
`;

const LAMPS_LIT_GLSL = `
  // The lights in the walls at the ends (surfaces.ts) fall on the floor in front of them
  float toWall = max(1.80 - abs(vFloor.x), 0.0);
  vec3 wallLight = vFloor.x < 0.0 ? vec3(1.0, 0.045, 0.030) * (1.0 + show.x) : vec3(0.02, 0.17, 1.0) * (1.0 + show.y);
  wallLight *= 0.0100 / (0.020 + toWall * toWall) + 0.040 * exp(-toWall * 2.4);
  reflectedLight.directDiffuse += diffuseColor.rgb * 2.2 * wallLight * tileFlat;
  // A wave of light runs out from under a HIVE that tipped
  if (pulse.w > 0.0) {
    float pulseAt = (length(vFloor.xy - pulse.xy) - pulse.z) / (0.05 + 0.09 * pulse.z);
    reflectedLight.directDiffuse += pulseColor * (exp(-pulseAt * pulseAt) + 0.25 * exp(-abs(pulseAt) * 0.8)) * pulse.w * (0.35 + 0.65 * grain.b) * (1.0 - gap) * tileFlat;
  }
`;

/** The foam tiles, matte like the real ones: grain, seams with rounded edges, and wear. For meshes in the field's frame, flat at 0. */
export default class Tiles {
  private seams = makeSeams();
  private grain: THREE.DataTexture;
  private material: THREE.Material;

  /** @param lamps The world's uniforms: the lamps' light falls on the floor (null = there are none). */
  constructor(renderer: THREE.WebGLRenderer, mode: GraphicsMode, lamps: Record<string, THREE.IUniform> | null) {
    this.grain = new THREE.DataTexture(foamGrain(384, GRAIN_CELLS), 384, 384);
    for (const picture of [this.seams, this.grain]) {
      picture.wrapS = picture.wrapT = THREE.RepeatWrapping;
      picture.minFilter = THREE.LinearMipmapLinearFilter;
      picture.magFilter = THREE.LinearFilter;
      picture.generateMipmaps = true;
      picture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      picture.needsUpdate = true;
    }
    // Neutral gray, a little darker than the real ones look in a bright gym: what is on them stands out
    const color = new THREE.Color(0.122, 0.124, 0.13);
    this.material =
      mode === "low-power"
        ? new THREE.MeshPhongMaterial({ color, specular: 0, side: THREE.DoubleSide })
        : new THREE.MeshStandardMaterial({ color, roughness: 1, side: THREE.DoubleSide });
    this.material.onBeforeCompile = (shader) => this.build(shader, lamps);
  }

  dress(mesh: THREE.Mesh) {
    if (mesh.material !== this.material) for (const old of [mesh.material].flat()) old.dispose();
    mesh.material = this.material;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.renderOrder = 800; // After what stands on it: only the part that shows has to be worked out
  }

  /**
   * The outermost tiles have notches where no neighbor's tabs fill them. On a real field those edges are cut straight: this lies
   * under the tiles and fills the notches with more of the same.
   */
  makeUnderlay(): THREE.Mesh {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2 * INSIDE, 2 * INSIDE).translate(0, 0, -0.0012),
      this.material
    );
    this.dress(mesh);
    mesh.renderOrder++;
    return mesh;
  }

  dispose() {
    this.seams.dispose();
    this.grain.dispose();
    this.material.dispose();
  }

  private build(shader: THREE.WebGLProgramParametersWithUniforms, lamps: Record<string, THREE.IUniform> | null) {
    Object.assign(shader.uniforms, lamps ?? {}, { tileSeams: { value: this.seams }, tileGrain: { value: this.grain } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFloor;\nvarying float vFloorUp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFloor = position;\nvFloorUp = normal.z;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>" + LOOK_GLSL + (lamps === null ? "" : LAMPS_GLSL))
      .replace("#include <map_fragment>", FOAM_GLSL)
      .replace("#include <lights_fragment_end>", LIT_GLSL + (lamps === null ? "" : LAMPS_LIT_GLSL));
    if (lamps !== null)
      shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_maps>", BUMPS_GLSL);
  }
}

/** One tile, and the parts of its neighbors' tabs that reach into its square. */
function makeSeams(): THREE.DataTexture {
  const size = SEAM_DOTS;
  // Whose tab is where: nobody's (0), the left neighbor's (1), the upper one's (2). A canvas is good at filling outlines
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillRect(0, 0, size, size);
  for (const [owner, dx, dy] of [
    [1, -1, 0],
    [2, 0, 1],
    [3, -1, 1]
  ]) {
    ctx.fillStyle = `rgb(${owner * 85}, 0, 0)`;
    ctx.beginPath();
    for (let i = 0; i < TILE_OUTLINE.length; i += 2)
      ctx.lineTo((TILE_OUTLINE[i] + dx) * size, (TILE_OUTLINE[i + 1] + dy) * size);
    ctx.fill();
  }
  const owners = ctx.getImageData(0, 0, size, size).data;

  const far = seamDistances(size);
  const picture = new Uint8Array(size * size * 4);
  const dot = TILE_PITCH / size;
  for (let i = 0; i < far.length; i++) {
    picture[i * 4] = Math.round((255 * far[i]) / SEAM_REACH);
    picture[i * 4 + 1] = Math.round(255 * Math.max(0, Math.min(1, (0.0017 - far[i]) / dot + 0.5)));
    picture[i * 4 + 2] = owners[i * 4];
    picture[i * 4 + 3] = 255;
  }
  return new THREE.DataTexture(picture, size, size);
}
