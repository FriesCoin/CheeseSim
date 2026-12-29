// Copyright (c) 2021-2026 Littleton Robotics
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { Pose3d, rotation3dToQuaternion } from "../../geometry";

/** Any number of the same thing, one or more meshes each. */
export default class ResizableInstancedMesh {
  private count = 0;
  private dummy = new THREE.Object3D();
  private meshes: (THREE.InstancedMesh | null)[];

  /** @param sources Their layers, and whether they cast and catch shadows, count for every one. */
  constructor(
    private parent: THREE.Object3D,
    private sources: THREE.Mesh[]
  ) {
    this.meshes = sources.map(() => null);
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

  setPoses(poses: Pose3d[]): void {
    // Resize instanced mesh
    if (poses.length > this.count) {
      if (this.count === 0) this.count = 1;
      while (this.count < poses.length) {
        this.count *= 2;
      }

      this.meshes.forEach((mesh, i) => {
        if (mesh !== null) {
          this.parent.remove(mesh);
          mesh.dispose();
        }

        const source = this.sources[i];
        const made = new THREE.InstancedMesh(source.geometry, source.material, this.count);
        made.name = source.name;
        made.layers.mask = source.layers.mask;
        made.castShadow = source.castShadow;
        made.receiveShadow = source.receiveShadow;
        made.renderOrder = source.renderOrder;
        made.frustumCulled = false;
        this.meshes[i] = made;
        this.parent.add(made);
      });
    }

    // Update all poses
    for (let i = 0; i < this.count; i++) {
      if (i < poses.length) {
        this.dummy.position.set(...poses[i].translation);
        this.dummy.rotation.setFromQuaternion(rotation3dToQuaternion(poses[i].rotation));
      } else {
        this.dummy.position.set(1e6, 1e6, 1e6);
      }
      this.dummy.updateMatrix();
      this.meshes.forEach((mesh) => {
        mesh?.setMatrixAt(i, this.dummy.matrix);
      });
    }

    // Trigger instanced mesh update
    this.meshes.forEach((mesh) => {
      if (mesh !== null) {
        mesh.instanceMatrix.needsUpdate = true;
      }
    });
  }
}
