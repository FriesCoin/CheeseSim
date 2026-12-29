// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";

type List = Float32Array | Uint8Array | Uint32Array;

/** A mesh on its way from a worker to the page. Its lists of numbers move over as they are, millions of them in no time. */
export type PackedMesh = {
  /** What it is: the page picks its material by that (surfaces.ts). */
  name: string;
  layers: number;
  castShadow: boolean;
  corners: { [attribute: string]: { list: List; size: number; normalized: boolean } };
  triangles: Uint32Array | null;
  /** The smallest detail in it, if there are finer or coarser copies of it (levels.ts), and the ball around it: x, y, z, radius. */
  detail?: number;
  around: [number, number, number, number];
  /** What is on it, for those named "picture". */
  picture?: ImageBitmap;
};

/** @param transfer Gets what has to move along with the message. */
export function packMesh(mesh: THREE.Mesh, transfer: Transferable[]): PackedMesh {
  const { attributes, index } = mesh.geometry;
  const move = <T extends List>(list: T): T => {
    // Its own memory, and none of anyone else's
    const own = (list.byteLength === list.buffer.byteLength ? list : list.slice()) as T;
    transfer.push(own.buffer as ArrayBuffer);
    return own;
  };
  const corners: PackedMesh["corners"] = {};
  for (const [name, attribute] of Object.entries(attributes)) {
    const { array, itemSize: size, count } = attribute;
    if (attribute instanceof THREE.BufferAttribute && (array instanceof Float32Array || array instanceof Uint8Array)) {
      corners[name] = { list: move(array), size, normalized: attribute.normalized };
      continue;
    }
    // Squeezed into whole numbers, or mixed with the others in one list
    const list = new Float32Array(count * size);
    for (let i = 0; i < list.length; i++) list[i] = attribute.getComponent(Math.floor(i / size), i % size);
    corners[name] = { list: move(list), size, normalized: false };
  }
  if (mesh.geometry.boundingSphere === null) mesh.geometry.computeBoundingSphere();
  const { center, radius } = mesh.geometry.boundingSphere!;
  const packed: PackedMesh = {
    name: mesh.name,
    layers: mesh.layers.mask,
    castShadow: mesh.castShadow,
    corners,
    triangles: index === null ? null : move(new Uint32Array(index.array)),
    detail: mesh.userData.detail,
    around: [center.x, center.y, center.z, radius]
  };
  if (mesh.name === "picture") {
    const { image } = (mesh.material as THREE.MeshBasicMaterial).map!;
    // Two parts can show the same one
    if (!transfer.includes(image)) transfer.push(image);
    packed.picture = image;
  }
  return packed;
}

export function unpackMesh(packed: PackedMesh): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  for (const [name, { list, size, normalized }] of Object.entries(packed.corners))
    geometry.setAttribute(name, new THREE.BufferAttribute(list, size, normalized));
  if (packed.triangles !== null) geometry.setIndex(new THREE.BufferAttribute(packed.triangles, 1));
  const [x, y, z, radius] = packed.around;
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), radius);
  const mesh = new THREE.Mesh(geometry);
  if (packed.detail !== undefined) mesh.userData.detail = packed.detail;
  mesh.name = packed.name;
  mesh.layers.mask = packed.layers;
  mesh.castShadow = packed.castShadow;
  if (packed.picture !== undefined) {
    // As a model has it: from the top left corner
    const map = new THREE.Texture(packed.picture);
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    map.needsUpdate = true;
    mesh.material = new THREE.MeshBasicMaterial({ map });
  }
  return mesh;
}
