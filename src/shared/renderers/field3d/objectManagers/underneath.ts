// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import type { Underneath } from "../workers/daylight";

/** Over the tape on the tiles (m). */
const HEIGHT = 0.004;

/** The floor under a robot and next to it is darker. This only takes light away, so it goes over whatever the floor looks like. */
export function makeUnderneath({ data, size, at: [x, y, wide, long] }: Underneath): THREE.Mesh {
  const picture = new THREE.DataTexture(data, ...size, THREE.RedFormat);
  picture.minFilter = picture.magFilter = THREE.LinearFilter;
  picture.unpackAlignment = 1;
  picture.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    uniforms: { picture: { value: picture } },
    transparent: true,
    depthWrite: false,
    // What is there times this
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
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
