// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * What things on the field are made of, except in Low power: aluminum and steel, clear polycarbonate, and everything else in its
 * own color. They look like what is around them, so they all reflect one picture of the world with the lamps over the field in
 * it (`takeSurroundings`), as well as the lights.
 */

import * as THREE from "three";
import type { GraphicsMode } from "../../Preferences";
import type World from "./world/World";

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

/** Z up, as the picture has it. */
const PICTURE_TURN = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));

/** What shiny things on the field reflect. Throw away the one before it yourself. */
export function takeSurroundings(renderer: THREE.WebGLRenderer, world: World): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene();
  const zUp = new THREE.Group();
  zUp.quaternion.copy(PICTURE_TURN);
  zUp.position.y = -EYE;
  scene.add(zUp);
  // More floor than there is, and brighter: metal that mirrored that much cheese would look like brass
  const extra: THREE.Mesh[] = [
    new THREE.Mesh(new THREE.CircleGeometry(140, 64).translate(0, 0, -0.1), makeGlow([0.38, 0.21, 0.06], "even")),
    new THREE.Mesh(new THREE.CircleGeometry(9, 64), makeGlow([0.42, 0.43, 0.47], "round"))
  ];
  const eye = new THREE.Vector3(0, 0, EYE);
  for (const [x, y, z, width, height, brightness] of LAMPS) {
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(width, height), makeGlow([1, 1, 0.97], "panel", brightness));
    lamp.position.set(x, y, z);
    lamp.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(eye, lamp.position, new THREE.Vector3(0, 1, 0)));
    extra.push(lamp);
  }
  zUp.add(...extra);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let picture!: THREE.WebGLRenderTarget;
  world.lendSky((sky) => {
    zUp.add(sky);
    picture = pmrem.fromScene(scene, 0, 0.05, 600);
  });
  pmrem.dispose();
  for (const mesh of extra) {
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  }
  return picture;
}

/** Plain light. Panels and round ones are soft at the edges, so what reflects one doesn't get a patch with a hard border. */
function makeGlow(color: [number, number, number], shape: "even" | "round" | "panel", brightness = 1): THREE.Material {
  const paint = {
    even: "gl_FragColor = vec4(color, 1.0);",
    round: "gl_FragColor = vec4(color, 1.0 - smoothstep(0.24, 0.5, length(at - 0.5)));",
    panel: "vec2 edge = smoothstep(0.0, 0.5, 0.5 - abs(at - 0.5)); gl_FragColor = vec4(color * edge.x * edge.y, 1.0);"
  }[shape];
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Vector3(...color).multiplyScalar(brightness) } },
    vertexShader:
      "varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 color; varying vec2 at; void main() { ${paint} }`,
    side: THREE.DoubleSide,
    transparent: shape !== "even",
    blending: shape === "panel" ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: shape === "even"
  });
}

/** Turns the reflections along when the field is turned (the robot's own view does that). */
export function turnSurroundings(scene: THREE.Scene, zUp: THREE.Object3D) {
  const turn = zUp.getWorldQuaternion(new THREE.Quaternion()).multiply(PICTURE_TURN.clone().invert());
  scene.environmentRotation.set(0, 2 * Math.atan2(turn.y, turn.w), 0);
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
export function makeMetal(look: { color?: THREE.ColorRepresentation; roughness?: number } = {}) {
  const material = new THREE.MeshStandardMaterial({
    color: look.color ?? 0xffffff,
    metalness: 1,
    roughness: look.roughness ?? 0.3,
    side: THREE.DoubleSide
  });
  material.onBeforeCompile = (shader) => {
    addGrain(shader);
    // The red and blue lights at the ends would paint it: it keeps most of their shine and little of their color
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_end>",
      "#include <lights_fragment_end>\nreflectedLight.directSpecular = mix(reflectedLight.directSpecular, vec3(dot(reflectedLight.directSpecular, vec3(0.2126, 0.7152, 0.0722))), 0.8);"
    );
  };
  return material;
}

/**
 * Clear plastic: nearly invisible straight on, and a mirror at a flat angle. The usual see-through material fades its
 * reflections together with itself, so here only its own color fades.
 */
export function makeClear(look: { color?: THREE.ColorRepresentation; opacity: number }) {
  const material = new THREE.MeshPhysicalMaterial({
    color: look.color ?? 0xffffff,
    metalness: 0,
    roughness: 0.05,
    ior: 1.585, // Polycarbonate
    transparent: true,
    opacity: look.opacity,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `float cover = clamp(diffuseColor.a + max(totalSpecular.r, max(totalSpecular.g, totalSpecular.b)), 0.0, 1.0);
      gl_FragColor = vec4(min((totalDiffuse * diffuseColor.a + totalSpecular) / max(cover, 0.001), vec3(2.2)), cover);`
    );
  };
  return material;
}

/**
 * Everything else in a CAD model: plastic, rubber and printed parts, in the colors the model has. In a robot's model plain grays
 * are aluminum. (In FIRST's field they can be plastic. Its metal is told apart by OptimizeGeometries.)
 */
function makePaint(grayIsMetal: boolean) {
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, vertexColors: true, roughness: 0.46 });
  material.onBeforeCompile = (shader) => {
    addGrain(shader);
    // The whitest plastic there is still keeps some of the light
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      "#include <color_fragment>\ndiffuseColor.rgb *= 0.84;"
    );
    if (!grayIsMetal) return;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <metalnessmap_fragment>",
      `#include <metalnessmap_fragment>
      float paintHigh = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
      float paintLow = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
      float bare = (1.0 - smoothstep(0.05, 0.16, (paintHigh - paintLow) / max(paintHigh, 0.02))) * smoothstep(0.14, 0.26, paintHigh)
        * (1.0 - smoothstep(0.70, 0.77, paintHigh));
      metalnessFactor = mix(metalnessFactor, 0.92, bare);
      roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.74, bare);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(max(paintHigh * 1.15, 0.55)), bare);`
    );
  };
  material.customProgramCacheKey = () => "paint" + grayIsMetal.toString();
  return material;
}

/** Gives a model that was just loaded its real materials. The floor, the sign and the tags have their own (FtcFieldDetail). */
export function dressSurfaces(root: THREE.Object3D, mode: GraphicsMode, what: "field" | "robot" | "ball") {
  const looks: { [name: string]: THREE.Material } = {};
  root.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const clear = mesh.name === "transparent";
    if (clear) mesh.renderOrder = 1; // Last, over what is behind it
    mesh.receiveShadow = !clear;
    if (mesh.name === "sign" || mesh.name.startsWith("aprilTag")) mesh.castShadow = true;
    if (["normal", "metal", "transparent"].includes(mesh.name))
      mesh.material = looks[mesh.name] ??= makeModelLook(mesh.name, mode, what);
  });
}

function makeModelLook(name: string, mode: GraphicsMode, what: "field" | "robot" | "ball") {
  if (mode === "low-power")
    return new THREE.MeshPhongMaterial({
      color: name === "metal" ? 0xa4a9b2 : 0xdddddd,
      vertexColors: true,
      side: THREE.DoubleSide,
      specular: name === "metal" ? 0x555555 : 0x111111,
      ...(name === "transparent" ? { transparent: true, opacity: 0.2, depthWrite: false } : {})
    });
  const material =
    name === "metal"
      ? makeMetal()
      : name === "transparent"
      ? makeClear({ opacity: 0.05 })
      : makePaint(what === "robot");
  material.vertexColors = true;
  return material;
}
