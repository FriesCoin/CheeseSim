// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Bare aluminum, steel and clear polycarbonate: things that look like what is around them. They reflect one picture of the
 * moon and its sky with a few bright lamps in it, taken once. Meshes named "metal" and "transparent" get them (`dressSurfaces`),
 * in every mode but Low power.
 */

import * as THREE from "three";
import type { GraphicsMode } from "../../Preferences";
import MoonArena from "./MoonArena";

/** Colors that are bare metal in FIRST's field model: every part there says it is metal, plastic too. */
const METAL_COLORS = new Set([0xe6e6e6, 0xb3b3b3, 0x9aa5af, 0x999999]);
export const isBareMetal = (color: THREE.Color) => METAL_COLORS.has(color.getHex());

/** The HIVEs' height: where the picture is taken from (m). */
const EYE = 1.2;

/** Lamps over the field: place (x, y, z), size and brightness. Their edges and streaks are what makes metal look like metal. */
const LAMPS: [number, number, number, number, number, number][] = [
  [-2.6, -1.8, 5, 1.6, 6, 7],
  [2.6, -1.8, 5, 1.6, 6, 7],
  [0, 3.4, 4.2, 6, 1.2, 5],
  [-6, -3, 2.6, 1.4, 4, 4.5],
  [6, 2, 2.6, 1.4, 4, 4.5]
];

/** What shiny things on the field reflect. The renderer owns it: call once. */
export function takeSurroundings(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const arena = new MoonArena();
  const zUp = new THREE.Group().add(arena.group);
  zUp.rotation.x = -Math.PI / 2;
  zUp.position.y = -EYE;
  // More floor than there is, and brighter: metal that mirrored that much cheese would look like brass
  const tiles = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshBasicMaterial({ color: 0xc3c5cb }));
  zUp.add(tiles);
  const eye = new THREE.Vector3(0, 0, EYE);
  for (const [x, y, z, width, height, brightness] of LAMPS) {
    // Soft at the edges, so a panel that reflects one doesn't get a white patch with a hard border
    const material = new THREE.ShaderMaterial({
      uniforms: { brightness: { value: brightness } },
      vertexShader:
        "varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform float brightness; varying vec2 at;
        void main() {
          vec2 edge = smoothstep(0.0, 0.5, 0.5 - abs(at - 0.5));
          gl_FragColor = vec4(vec3(1.0, 1.0, 0.97) * brightness * edge.x * edge.y, 1.0);
        }`,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    lamp.position.set(x, y, z);
    lamp.up.set(0, 1, 0);
    const turn = new THREE.Matrix4().lookAt(eye, lamp.position, lamp.up);
    lamp.quaternion.setFromRotationMatrix(turn);
    zUp.add(lamp);
  }
  scene.add(zUp);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const picture = pmrem.fromScene(scene, 0, 0.05, 400).texture;
  pmrem.dispose();
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    (object.material as THREE.Material).dispose();
  });
  return picture;
}

const GRAIN_GLSL = `
  float grainHash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float grain(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(grainHash(i), grainHash(i + vec3(1, 0, 0)), f.x), mix(grainHash(i + vec3(0, 1, 0)), grainHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(grainHash(i + vec3(0, 0, 1)), grainHash(i + vec3(1, 0, 1)), f.x), mix(grainHash(i + vec3(0, 1, 1)), grainHash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }
`;

type Shader = { vertexShader: string; fragmentShader: string };

/** Handling marks: a surface that is smoother here and duller there. */
function addGrain(shader: Shader) {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vPlace;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlace = position;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vPlace;" + GRAIN_GLSL)
    .replace(
      "#include <roughnessmap_fragment>",
      "#include <roughnessmap_fragment>\nroughnessFactor *= 0.85 + 0.16 * grain(vPlace * 40.0) + 0.14 * grain(vPlace * 420.0);"
    );
}

/** Bare metal. It has no color of its own in the light, only in what it reflects. */
export function makeMetal(
  surroundings: THREE.Texture,
  look: { color?: THREE.ColorRepresentation; roughness?: number }
) {
  const material = new THREE.MeshStandardMaterial({
    color: look.color ?? 0xffffff,
    metalness: 1,
    roughness: look.roughness ?? 0.3,
    envMap: surroundings,
    side: THREE.DoubleSide
  });
  material.onBeforeCompile = (shader) => {
    addGrain(shader);
    // The arena's red and blue lights would paint it: it keeps their shine and not their color
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_end>",
      "#include <lights_fragment_end>\nreflectedLight.directSpecular = vec3(dot(reflectedLight.directSpecular, vec3(0.2126, 0.7152, 0.0722)));"
    );
  };
  return material;
}

/**
 * Clear plastic: nearly invisible straight on, and a mirror at a flat angle. The usual see-through material fades its
 * reflections together with itself, so here only its own color fades.
 */
export function makeClear(surroundings: THREE.Texture, look: { color?: THREE.ColorRepresentation; opacity: number }) {
  const material = new THREE.MeshPhysicalMaterial({
    color: look.color ?? 0xffffff,
    metalness: 0,
    roughness: 0.05,
    ior: 1.585, // Polycarbonate
    envMap: surroundings,
    transparent: true,
    opacity: look.opacity,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `float cover = clamp(diffuseColor.a + max(totalSpecular.r, max(totalSpecular.g, totalSpecular.b)), 0.0, 1.0);
      gl_FragColor = vec4((totalDiffuse * diffuseColor.a + totalSpecular) / max(cover, 0.001), cover);`
    );
  };
  return material;
}

/** Gives the metal and the clear plastic of something that was just loaded their real materials. */
export function dressSurfaces(root: THREE.Object3D, surroundings: THREE.Texture | null, mode: GraphicsMode) {
  if (surroundings === null) return;
  root.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const old = mesh.material as THREE.MeshPhongMaterial;
    if (mesh.name === "metal") mesh.material = makeMetal(surroundings, { color: old.color });
    else if (mesh.name === "transparent")
      mesh.material = makeClear(surroundings, { color: old.color, opacity: Math.min(old.opacity, 0.05) });
    else return;
    // Standard has no tone mapping, so a lamp's reflection would be plain white
    if (mode !== "cinematic") mesh.material.envMapIntensity = mesh.name === "metal" ? 0.8 : 0.5;
    mesh.material.vertexColors = old.vertexColors;
    old.dispose();
    mesh.renderOrder = mesh.name === "transparent" ? 1 : 0;
    // Light goes through clear plastic
    mesh.castShadow = mesh.name === "metal";
    mesh.receiveShadow = mesh.name === "metal" && mode === "cinematic";
  });
}
