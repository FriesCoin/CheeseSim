// Copyright (c) 2021-2026 Littleton Robotics
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { Pose3d, rotation3dToQuaternion } from "../../geometry";
import { Seen, levelFor } from "./levels";

/** Any number of the same thing, one or more meshes each. Each one is drawn as fine as it has to be from where you look (levels.ts). */
export default class ResizableInstancedMesh {
  private places: THREE.Matrix4[] = [];
  private amount = 0;
  private room = 0;
  private moved = false;
  /** Where it was looked at from last, in the parent's frame. */
  private last: Seen = { eye: new THREE.Vector3(Infinity, 0, 0), dot: 0 };
  private meshes: (THREE.InstancedMesh | null)[];
  private levels: number[];

  /** @param sources Their layers, and whether they cast and catch shadows, count for every one. */
  constructor(
    private parent: THREE.Object3D,
    private sources: THREE.Mesh[]
  ) {
    this.meshes = sources.map(() => null);
    this.levels = [...new Set(sources.map((source) => source.userData.detail as number | undefined))]
      .filter((detail) => detail !== undefined)
      .sort((a, b) => a - b);
  }

  dispose(disposeGeometries = true, disposeMaterials = true): void {
    this.meshes.forEach((mesh) => {
      if (mesh !== null) {
        this.parent.remove(mesh);
        mesh.dispose();
      }
    });

    this.sources.forEach((source) => {
      if (disposeGeometries) {
        source.geometry.dispose();
      }
      if (disposeMaterials) {
        if (Array.isArray(source.material)) {
          source.material.forEach((material) => material.dispose());
        } else {
          source.material.dispose();
        }
      }
    });
  }

  /** Where they are. They get there with the next `look`. */
  setPoses(poses: Pose3d[]): void {
    const one = new THREE.Vector3(1, 1, 1);
    const at = new THREE.Vector3();
    poses.forEach(({ translation, rotation }, i) => {
      this.places[i] ??= new THREE.Matrix4();
      this.places[i].compose(at.set(...translation), rotation3dToQuaternion(rotation), one);
    });
    this.amount = poses.length;
    this.moved = true;
  }

  /** Call before each picture. */
  look({ eye, dot }: Seen): void {
    const from = this.parent.worldToLocal(eye.clone());
    if (!this.moved && dot === this.last.dot && from.distanceToSquared(this.last.eye) < 1e-10) return;
    this.moved = false;
    this.last = { eye: from, dot };
    if (this.amount > this.room) this.makeRoom();

    const middle = new THREE.Vector3();
    this.meshes.forEach((mesh, k) => {
      if (mesh === null) return;
      const { detail } = this.sources[k].userData;
      let count = 0;
      for (let i = 0; i < this.amount; i++) {
        if (detail !== undefined) {
          const { center, radius } = this.sources[k].geometry.boundingSphere!;
          const distance = middle.copy(center).applyMatrix4(this.places[i]).distanceTo(from) - radius;
          if (levelFor(this.levels, distance, dot) !== detail) continue;
        }
        mesh.setMatrixAt(count++, this.places[i]);
      }
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    });
  }

  private makeRoom() {
    this.room = Math.max(1, this.room);
    while (this.room < this.amount) this.room *= 2;
    this.meshes.forEach((mesh, i) => {
      if (mesh !== null) {
        this.parent.remove(mesh);
        mesh.dispose();
      }
      const source = this.sources[i];
      const made = new THREE.InstancedMesh(source.geometry, source.material, this.room);
      made.name = source.name;
      made.layers.mask = source.layers.mask;
      made.castShadow = source.castShadow;
      made.receiveShadow = source.receiveShadow;
      made.renderOrder = source.renderOrder;
      made.frustumCulled = false;
      this.meshes[i] = made;
      this.parent.add(made);
      made.updateMatrixWorld();
    });
  }
}
