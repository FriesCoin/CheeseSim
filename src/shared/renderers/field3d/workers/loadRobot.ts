// Copyright (c) 2021-2026 Littleton Robotics
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { GLTF, GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Config3dRobot } from "../../../CheeseScopeAssets";
import type { GraphicsMode } from "../../../Preferences";
import { rotationSequenceToQuaternion } from "../../../geometry";
import optimizeGeometries from "../OptimizeGeometries";
import { FINE } from "../layers";
import { makeCopies } from "./makeCopies";
import { PackedMesh, packMesh } from "./pack";

self.onmessage = (event) => {
  // WORKER SETUP
  self.onmessage = null;
  let { id, payload } = event.data;
  function resolve(result: any, transfer: Transferable[]) {
    // @ts-expect-error
    self.postMessage({ id: id, payload: result }, transfer);
  }

  // MAIN LOGIC

  const robotConfig: Config3dRobot = payload.robotConfig;
  const mode: GraphicsMode = payload.mode;
  /** The body, then each moving part. */
  const meshes: PackedMesh[][] = [];
  const transfer: Transferable[] = [];

  const gltfLoader = new GLTFLoader();
  Promise.all([
    gltfLoader.loadAsync(robotConfig.path),
    ...robotConfig.components.map((_, index) =>
      gltfLoader.loadAsync(robotConfig.path.slice(0, -4) + "_" + index.toString() + ".glb")
    )
  ]).then((gltfs) => {
    let gltfScenes = (gltfs as GLTF[]).map((gltf) => gltf.scene);
    for (let index = 0; index < gltfScenes.length; index++) {
      let scene = gltfScenes[index];
      if (index === 0) {
        scene.rotation.setFromQuaternion(rotationSequenceToQuaternion(robotConfig!.rotations));
        scene.position.set(...robotConfig!.position);
      }

      let optimized = optimizeGeometries(scene, mode, !robotConfig.disableSimplification);
      const sceneMeshes: THREE.Mesh[] = [];
      for (const mesh of [optimized.normal[0], optimized.metal[0], optimized.carbon[0], optimized.transparent[0]])
        if (mesh !== undefined) sceneMeshes.push(...makeCopies(mesh, mode));
      for (const mesh of optimized.pictures) {
        if (mode !== "low-power") mesh.layers.set(FINE);
        sceneMeshes.push(mesh);
      }
      // Tag plates (e.g. the sim's HIVE models) stay separate so RobotManager can give them real AprilTags
      sceneMeshes.push(...optimized.aprilTags);
      meshes.push(sceneMeshes.map((mesh) => packMesh(mesh, transfer)));
    }

    resolve(meshes, transfer);
  });
};
