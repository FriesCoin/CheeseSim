// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * What things on the field are made of, except in Low power: aluminum and steel, clear polycarbonate, and everything else in its
 * own color. They look like what is around them, so they all reflect one picture of the world with the lamps over the field in
 * it (`takeSurroundings`), as well as the lights. Metal and plastic also wear PBR maps, painted here (`pbrMaps`).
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

/** Smooth noise that repeats, with `across` x `down` random values in the picture. */
function noise(across: number, down: number) {
  const values = Array.from({ length: across * down }, Math.random);
  const at = (x: number, y: number) => values[(y % down) * across + (x % across)];
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (u: number, v: number) => {
    const x = Math.floor(u * across);
    const y = Math.floor(v * down);
    const f = ease(u * across - x);
    const top = at(x, y) + (at(x + 1, y) - at(x, y)) * f;
    const low = at(x, y + 1) + (at(x + 1, y + 1) - at(x, y + 1)) * f;
    return top + (low - top) * ease(v * down - y);
  };
}

/** Thin scratches, mostly along the brushing: how deep each dot of a repeating picture is cut (0 to 1). */
function scratches(size: number, count: number): Float32Array {
  const cuts = new Float32Array(size * size);
  for (let n = 0; n < count; n++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const turn = (Math.random() - 0.5) * (Math.random() < 0.1 ? 2.5 : 0.25); // A few go across
    const length = size * (0.03 + 0.22 * Math.random());
    const depth = 0.15 + 0.35 * Math.random();
    for (let t = 0; t < length; t++) {
      const column = Math.floor(x + t * Math.cos(turn) + size) % size;
      const row = Math.floor(y + t * Math.sin(turn) + size) % size;
      // Fades out at both ends
      cuts[row * size + column] = depth * Math.sin((Math.PI * t) / length);
    }
  }
  return cuts;
}

/** One set of PBR maps in one picture: red and green = how the normal leans, blue = roughness, alpha = color. Gray = no change. */
function makeMap(height: (u: number, v: number, i: number) => number, relief: number, size = 256): THREE.DataTexture {
  const step = 1 / size;
  const data = new Uint8ClampedArray(size * size * 4);
  const marks = noise(6, 6); // Handling marks
  // Every height once: the lean needs the neighbors'
  const high = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) high[i] = height((i % size) * step, Math.floor(i / size) * step, i);
  for (let i = 0; i < size * size; i++) {
    const x = i % size;
    const y = Math.floor(i / size);
    const h = high[i];
    data.set(
      [
        128 + relief * (h - high[y * size + ((x + 1) % size)]),
        128 + relief * (h - high[((y + 1) % size) * size + x]),
        128 + 80 * (h - 0.5) + 100 * (marks(x * step, y * step) - 0.5),
        128 + 100 * (h - 0.5)
      ],
      i * 4
    );
  }
  const map = new THREE.DataTexture(new Uint8Array(data.buffer), size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 16;
  map.needsUpdate = true;
  return map;
}

let maps: { [name: string]: THREE.IUniform<THREE.Texture> } | undefined;

/** Molded plastic's pebbles and brushed metal's streaks and scratches. Painted once, when first needed. */
function pbrMaps() {
  if (!maps) {
    const broad = noise(40, 40);
    const fine = noise(128, 128);
    // Brushing: wide bands, streaks, and hairlines on top
    const band = noise(3, 48);
    const streak = noise(6, 160);
    const hair = noise(24, 384);
    const grain = noise(384, 384);
    const cuts = scratches(1024, 260);
    maps = {
      plasticMap: { value: makeMap((u, v) => 0.65 * broad(u, v) + 0.35 * fine(u, v), 150) },
      metalMap: {
        value: makeMap(
          (u, v, i) => 0.25 * band(u, v) + 0.35 * streak(u, v) + 0.32 * hair(u, v) + 0.08 * grain(u, v) - cuts[i],
          80,
          1024
        )
      }
    };
  }
  return maps;
}

/** The models have no places for pictures on them, so the maps are laid on from three sides. */
const PBR_GLSL = `
  uniform sampler2D plasticMap;
  uniform sampler2D metalMap;
  uniform mat3 normalMatrix;
  varying vec3 vPlace;
  varying vec3 vOut;
  vec4 onThreeSides(sampler2D map, vec3 p, vec3 w, out vec3 lean) {
    vec4 x = texture2D(map, p.yz), y = texture2D(map, p.xz), z = texture2D(map, p.xy);
    lean = vec3(0.0, x.xy * 2.0 - 1.0) * w.x + vec3(y.x * 2.0 - 1.0, 0.0, y.y * 2.0 - 1.0) * w.y + vec3(z.xy * 2.0 - 1.0, 0.0) * w.z;
    return x * w.x + y * w.y + z * w.z;
  }
`;

type Shader = { vertexShader: string; fragmentShader: string; uniforms: { [name: string]: THREE.IUniform } };

/** Plastic maps on what isn't metal, brushed ones on what is. */
function addPbr(shader: Shader) {
  Object.assign(shader.uniforms, pbrMaps());
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vPlace;\nvarying vec3 vOut;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlace = position;\nvOut = normal;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>" + PBR_GLSL)
    .replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
      vec3 sides = pow(abs(normalize(vOut)), vec3(4.0));
      sides /= sides.x + sides.y + sides.z;
      vec3 plasticLean, metalLean;
      vec4 plastic = onThreeSides(plasticMap, vPlace * 45.0, sides, plasticLean);
      vec4 metal = onThreeSides(metalMap, vPlace * 22.0, sides, metalLean);
      vec4 pbr = mix(plastic, metal, metalnessFactor);
      roughnessFactor *= 0.5 + pbr.b;
      diffuseColor.rgb *= 0.9 + 0.2 * pbr.a;
      normal = normalize(normal + normalMatrix * mix(plasticLean, metalLean, metalnessFactor));`
    );
}

/** Bare metal. It has no color of its own in the light, only in what it reflects. */
export function makeMetal(look: { color?: THREE.ColorRepresentation; roughness?: number } = {}) {
  const material = new THREE.MeshStandardMaterial({
    color: look.color ?? 0xffffff,
    metalness: 1,
    roughness: look.roughness ?? 0.3
  });
  material.onBeforeCompile = (shader) => {
    addPbr(shader);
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
    side: THREE.DoubleSide,
    forceSinglePass: true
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
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46 });
  material.onBeforeCompile = (shader) => {
    addPbr(shader);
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
      // Dark gray is rubber or the case of something: dull
      float dull = (1.0 - smoothstep(0.10, 0.25, (paintHigh - paintLow) / max(paintHigh, 0.02))) * smoothstep(0.02, 0.04, paintHigh)
        * (1.0 - smoothstep(0.10, 0.14, paintHigh));
      roughnessFactor = mix(roughnessFactor, 0.74, dull);
      metalnessFactor = mix(metalnessFactor, 0.92, bare);
      roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.74, bare);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(max(paintHigh * 1.15, 0.55)), bare);`
    );
  };
  material.customProgramCacheKey = () => "paint" + grayIsMetal.toString();
  return material;
}

/** A bundle of fibers is this wide (m): a quarter of what the weave repeats after on the team's plates. */
const TOW = 0.0014;

/**
 * Carbon fiber plates and tubes: flat bundles woven over two and under two, each row one farther along, which makes the diagonal
 * ribs. Bundles that run one way shine where the others are dark. Under a clear, smooth skin.
 */
function makeCarbon(mode: GraphicsMode) {
  const plain = mode === "low-power";
  const look = { vertexColors: true };
  const material = plain
    ? new THREE.MeshPhongMaterial({ ...look, specular: 0x222222 })
    : new THREE.MeshPhysicalMaterial({ ...look, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.28 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPlace;\nvarying vec3 vOut;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlace = position;\nvOut = normal;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>" + TWILL_GLSL)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
      vec3 facing = abs(vOut);
      // Laid on from the side it faces most
      vec2 flat_ = facing.x > facing.y && facing.x > facing.z ? vPlace.yz : facing.y > facing.z ? vPlace.xz : vPlace.xy;
      vec2 tows = flat_ / ${TOW};
      // Too small to see from far away: only its average is left
      float weaveNear = 1.0 - smoothstep(0.65, 1.5, max(length(dFdx(tows)), length(dFdy(tows))));
      vec3 weave = twill(tows);
      diffuseColor.rgb *= mix(1.75, 0.35 + 5.2 * weave.z, weaveNear);`
      );
    if (plain) return;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
      vec2 lean = weave.xy * weaveNear;
      vec3 tilt = facing.x > facing.y && facing.x > facing.z ? vec3(0.0, lean) : facing.y > facing.z ? vec3(lean.x, 0.0, lean.y) : vec3(lean, 0.0);
      normal = normalize(normal + normalMatrix * tilt);`
    );
  };
  material.customProgramCacheKey = () => "carbon" + plain.toString();
  return material;
}

const TWILL_GLSL = `
  varying vec3 vPlace;
  varying vec3 vOut;
  uniform mat3 normalMatrix;
  /** x, y: which way the bundle on top leans here. z: how much light it catches. p: in bundles. */
  vec3 twill(vec2 p) {
    vec2 cell = floor(p), f = p - cell;
    float row = mod(cell.x + cell.y, 4.0);
    bool upright = row < 2.0;
    float across = (upright ? f.x : f.y) - 0.5, along = mod(row, 2.0) + (upright ? f.y : f.x) - 1.0;
    float light = (upright ? 1.0 : 0.16) * (1.0 - 0.62 * along * along) * (1.0 - 4.0 * pow(abs(across), 3.0));
    vec2 lean = vec2(across * 0.62, along * 0.34);
    return vec3(upright ? lean : lean.yx, light);
  }
`;

/**
 * Gives a model that was just loaded its real materials. The floor, the sign and the tags have their own (FtcFieldDetail).
 * Only what faces you is drawn: the other sides are inside, where nobody sees them (OptimizeGeometries.closeUp).
 */
export function dressSurfaces(root: THREE.Object3D, mode: GraphicsMode, what: "field" | "robot" | "ball") {
  const looks: { [name: string]: THREE.Material } = {};
  root.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const clear = mesh.name === "transparent";
    if (clear) mesh.renderOrder = 1; // Last, over what is behind it
    mesh.receiveShadow = !clear;
    if (mesh.name === "sign" || mesh.name.startsWith("aprilTag")) mesh.castShadow = true;
    if (["normal", "metal", "carbon", "transparent"].includes(mesh.name))
      mesh.material = looks[mesh.name] ??= makeModelLook(mesh.name, mode, what);
    // Shadows are thrown by both sides
    if (mesh.name === "shadow")
      mesh.material = looks.shadow ??= new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    if (mesh.name === "picture") mesh.material = withPicture((mesh.material as THREE.MeshBasicMaterial).map!, mode);
  });
}

/** Printed on, or a sticker: cut out along the edge of what is in the picture. */
function withPicture(map: THREE.Texture, mode: GraphicsMode): THREE.Material {
  const look = {
    color: new THREE.Color().setScalar(0.84),
    map,
    side: THREE.DoubleSide,
    alphaTest: 0.5,
    alphaToCoverage: true
  };
  const material =
    mode === "low-power"
      ? new THREE.MeshPhongMaterial({ ...look, specular: 0x111111 })
      : new THREE.MeshPhysicalMaterial({
          ...look,
          roughness: 0.6,
          // Less shine, or black turns gray under the lamps
          specularIntensity: 0.35,
          // Colors stay colors on the side the sun doesn't reach
          emissive: 0xffffff,
          emissiveMap: map,
          emissiveIntensity: 0.14
        });
  material.addEventListener("dispose", () => map.dispose());
  return material;
}

function makeModelLook(name: string, mode: GraphicsMode, what: "field" | "robot" | "ball") {
  if (name === "carbon") return makeCarbon(mode);
  if (mode === "low-power")
    return new THREE.MeshPhongMaterial({
      color: name === "metal" ? 0xa4a9b2 : 0xdddddd,
      vertexColors: true,
      specular: name === "metal" ? 0x555555 : 0x111111,
      ...(name === "transparent"
        ? { transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }
        : {})
    });
  const material =
    name === "metal"
      ? makeMetal(what === "robot" ? { roughness: 0.44 } : {})
      : name === "transparent"
      ? makeClear({ opacity: 0.05 })
      : makePaint(what === "robot");
  material.vertexColors = true;
  return material;
}
