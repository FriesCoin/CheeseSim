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
import { SHOW } from "./world/heaven";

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
      `#include <roughnessmap_fragment>
      // Only what is bigger than a pixel, or it would sparkle
      float grainNear = 1.0 - smoothstep(0.0006, 0.0020, max(length(dFdx(vPlace)), length(dFdy(vPlace))));
      roughnessFactor *= 0.85 + 0.16 * grain(vPlace * 40.0) + 0.14 * mix(0.5, grain(vPlace * 420.0), grainNear);`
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
 * Clear plastic: nearly invisible straight on, a mirror at a flat angle, and bright at its cut edges (markRims.ts), where the light that
 * got into it comes out. The usual see-through material fades its reflections together with itself, so here only its own color fades.
 */
export function makeClear(look: { color?: THREE.ColorRepresentation; opacity: number; rims?: boolean }) {
  const material = new THREE.MeshPhysicalMaterial({
    color: look.color ?? 0xffffff,
    metalness: 0,
    roughness: 0.05,
    ior: 1.585, // Polycarbonate
    envMapIntensity: 0.75,
    transparent: true,
    opacity: look.opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexColors: look.rims === true
  });
  if (look.rims !== true) {
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", CLEAR_GLSL);
    };
    return material;
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.show = SHOW;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPanel;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPanel = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPanel;\nuniform vec2 show;")
      .replace("#include <color_fragment>", "")
      // The walls mirror the floor, which is darker than the one in the picture around the field
      .replace(
        "#include <lights_fragment_end>",
        "#include <lights_fragment_end>\nif (max(abs(vPanel.x), abs(vPanel.y)) > 1.76) reflectedLight.indirectSpecular *= 0.4;"
      )
      .replace("#include <opaque_fragment>", "vec3 own = sheetLight(vPanel, vColor, show);\n" + CLEAR_GLSL)
      .replace("void main() {", SHEET_GLSL + "void main() {");
  };
  material.customProgramCacheKey = () => "sheet";
  return material;
}

/** `own` = light that comes out of the plastic itself. */
const CLEAR_GLSL = `
  #ifndef USE_COLOR
    vec3 own = vec3(0.0);
  #endif
  float shine = max(totalSpecular.r, max(totalSpecular.g, totalSpecular.b));
  float cover = clamp(diffuseColor.a + shine + max(own.r, max(own.g, own.b)) * 0.45, 0.0, 1.0);
  gl_FragColor = vec4(min((totalDiffuse * diffuseColor.a + totalSpecular + own) / max(cover, 0.001), vec3(3.0)), cover);
`;

/**
 * The panels at the ends of the field stand on a strip of light in their alliance's color. It hardly shines up into the plastic: the
 * drivers look through it.
 */
const SHEET_GLSL = `
  vec3 sheetLight(vec3 at, vec3 mark, vec2 show) {
    const vec3 RED = vec3(1.0, 0.055, 0.035), BLUE = vec3(0.03, 0.22, 1.0), PLAIN = vec3(0.62, 0.70, 0.86);
    float rim = 1.0 - mark.g;
    if (rim * max(mark.r, mark.b) > 0.5) // A HIVE's
      return mark.r > 0.5 ? mix(PLAIN, RED, 0.5) * (0.5 + show.x) : mix(PLAIN, BLUE, 0.5) * (0.5 + show.y);
    float up = max(at.z - 0.012, 0.0);
    float isEnd = smoothstep(1.76, 1.785, abs(at.x)) * step(abs(at.y), abs(at.x));
    vec3 end = at.x < 0.0 ? RED * (1.0 + show.x) : BLUE * (1.0 + show.y);
    vec3 c = end * isEnd * (0.95 * exp(-up * 60.0) + 0.055 * exp(-up * 14.0));
    return c + rim * mix(PLAIN * 0.42, mix(PLAIN, end, 0.6) * 0.85, isEnd);
  }
`;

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
    if (!grayIsMetal) {
      // On the field: black is anodized, with a sheen. Tape is woven, and dull
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
          float paintLight = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
          roughnessFactor *= mix(0.70, 1.0, smoothstep(0.015, 0.05, paintLight));
          float tape = step(vPlace.z, 0.0025) * step(-0.0165, vPlace.z) * step(0.05, paintLight);
          vec2 weave = sin(vPlace.xy * 2600.0);
          float weaveNear = 1.0 - smoothstep(0.0006, 0.0016, max(length(dFdx(vPlace.xy)), length(dFdy(vPlace.xy))));
          roughnessFactor = mix(roughnessFactor, 0.92, tape);
          diffuseColor.rgb *= 1.0 - tape * (0.06 * grain(vPlace * 60.0) + 0.16 * weaveNear * (0.5 - 0.5 * weave.x * weave.y));`
      );
      return;
    }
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
      ...(name === "transparent" ? { transparent: true, opacity: 0.11, depthWrite: false } : {})
    });
  const material =
    name === "metal"
      ? makeMetal()
      : name === "transparent"
      ? makeClear({ opacity: 0.018, rims: what === "field" })
      : makePaint(what === "robot");
  material.vertexColors = true;
  return material;
}
