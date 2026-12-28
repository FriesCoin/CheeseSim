// Copyright (c) 2021-2026 Littleton Robotics
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";

const IN = 0.0254;
const SIZE = 144 * IN;
const WALL_HEIGHT = 12 * IN;
const TUBE = 0.01;

/** A plain field, for when the game's own field model isn't installed. */
export default function makeEvergreenField(materialSpecular: THREE.Color, materialShininess: number): THREE.Object3D {
  const field = new THREE.Group();
  const metal = () => new THREE.MeshPhongMaterial({ color: 0xdddddd });
  const tube = (length: number) => new THREE.Mesh(new THREE.CylinderGeometry(TUBE, TUBE, length, 12), metal());

  const carpet = new THREE.Mesh(
    new THREE.PlaneGeometry(SIZE, SIZE),
    new THREE.MeshPhongMaterial({ color: 0x888888, side: THREE.DoubleSide })
  );
  carpet.name = "carpet";
  field.add(carpet);

  // Clear walls on the audience and far sides, red and blue walls at the ends
  for (const side of [-1, 1]) {
    for (const end of [false, true]) {
      const at = (side * SIZE) / 2;
      const wall = new THREE.Group();
      for (const z of [0, WALL_HEIGHT]) {
        const rail = tube(SIZE);
        rail.position.z = z;
        wall.add(rail);
      }
      for (let i = 0; i < 4; i++) {
        const post = tube(WALL_HEIGHT);
        post.rotateX(Math.PI / 2);
        post.position.set(0, -SIZE / 2 + (i * SIZE) / 3, WALL_HEIGHT / 2);
        wall.add(post);
      }
      const panel = new THREE.Mesh(
        new THREE.PlaneGeometry(SIZE, WALL_HEIGHT),
        new THREE.MeshPhongMaterial({
          color: end ? (side < 0 ? 0xa66363 : 0x6379a6) : 0xffffff,
          side: THREE.DoubleSide,
          transparent: !end,
          opacity: end ? 1 : 0.25
        })
      );
      panel.rotateX(Math.PI / 2);
      panel.rotateY(Math.PI / 2);
      panel.position.z = WALL_HEIGHT / 2;
      wall.add(panel);
      if (end) wall.position.x = at;
      else {
        wall.position.y = at;
        wall.rotateZ(Math.PI / 2);
      }
      field.add(wall);
    }
  }

  field.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !(mesh.material instanceof THREE.MeshPhongMaterial)) return;
    if (mesh !== carpet) {
      mesh.material.specular = materialSpecular;
      mesh.material.shininess = materialShininess;
      mesh.castShadow = true;
    }
    mesh.receiveShadow = true;
  });
  return field;
}
