// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import type { Underneath } from "../workers/daylight";

/** Over the tape on the tiles (m). */
const HEIGHT = 0.004;

/** Something on the floor that only takes light away: what is there times this. It goes over whatever the floor looks like. */
const DARKER = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.ZeroFactor,
  blendDst: THREE.SrcColorFactor
} as const;

/** The floor under a robot and next to it is darker. */
export function makeUnderneath({ data, size, at: [x, y, wide, long] }: Underneath): THREE.Mesh {
  const picture = new THREE.DataTexture(data, ...size, THREE.RedFormat);
  picture.minFilter = picture.magFilter = THREE.LinearFilter;
  picture.unpackAlignment = 1;
  picture.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    uniforms: { picture: { value: picture } },
    ...DARKER,
    vertexShader: `
      varying vec2 at;
      void main() {
        at = uv;
        #include <begin_vertex>
        #include <project_vertex>
      }`,
    fragmentShader: `
      varying vec2 at;
      uniform sampler2D picture;
      void main() {
        gl_FragColor = vec4(texture2D(picture, at).rrr, 1.0);
        #include <colorspace_fragment>
      }`
  });
  material.addEventListener("dispose", () => picture.dispose());
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(wide, long).translate(x + wide / 2, y + long / 2, HEIGHT),
    material
  );
  mesh.name = "underneath";
  mesh.renderOrder = -1; // Before anything clear
  return mesh;
}

/** The dark spot is this many times as wide as the ball. */
const SPOT = 1.9;

/**
 * The floor under balls: each hides a part of the sky from it. To draw with the balls' own places, in the field's frame. A ball that
 * isn't on the floor has none.
 */
export function makeSpot(radius: number): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: { radius: { value: radius } },
    ...DARKER,
    vertexShader: `
      varying vec2 at;
      varying float touches;
      uniform float radius;
      void main() {
        vec3 middle = instanceMatrix[3].xyz;
        touches = 1.0 - smoothstep(0.1, 1.3, middle.z / radius - 1.0);
        at = position.xy * ${SPOT.toFixed(1)};
        vec3 place = vec3(middle.xy + at * radius * step(0.001, touches), ${HEIGHT});
        gl_Position = projectionMatrix * modelViewMatrix * vec4(place, 1.0);
      }`,
    fragmentShader: `
      varying vec2 at;
      varying float touches;
      void main() {
        // How much of the sky a ball on the floor hides, this many of its radii away
        float far = 1.0 + dot(at, at);
        float hides = inversesqrt(far) / far * (1.0 - smoothstep(${(SPOT * 0.6).toFixed(2)}, ${SPOT.toFixed(
          1
        )}, length(at)));
        gl_FragColor = vec4(vec3(1.0 - 0.72 * hides * touches), 1.0);
        #include <colorspace_fragment>
      }`
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.name = "spot";
  mesh.renderOrder = -1;
  return mesh;
}
