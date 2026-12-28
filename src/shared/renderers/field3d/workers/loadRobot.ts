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
import { SHADOW_ONLY } from "../ObjectManager";
import optimizeGeometries from "../OptimizeGeometries";
import thinOut from "../thinOut";
import { prepareTransfer } from "./prepareTransfer";

/** The smallest detail worth drawing (m). Cinematic draws the CAD as it is. */
const DETAIL = { standard: 0.002, "low-power": 0.005 };
const SHADOW_DETAIL = 0.008;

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
  const materialSpecular = new THREE.Color().fromArray(payload.materialSpecular);
  const materialShininess: number = payload.materialShininess;

  let meshes: THREE.MeshJSON[][] = [];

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

      let optimized = optimizeGeometries(
        scene,
        mode,
        materialSpecular,
        materialShininess,
        !robotConfig.disableSimplification
      );
      let sceneMeshes: THREE.Mesh[] = [];
      if (optimized.normal.length > 0) sceneMeshes.push(optimized.normal[0]);
      if (optimized.transparent.length > 0) sceneMeshes.push(optimized.transparent[0]);
      // Tag plates (e.g. the sim's HIVE models) stay separate so RobotManager can give them real AprilTags
      optimized.aprilTags.forEach((mesh) => sceneMeshes.push(mesh));
      if (mode !== "cinematic") {
        for (const mesh of [optimized.normal[0], optimized.transparent[0]]) {
          if (mesh !== undefined) mesh.geometry = thinOut(mesh.geometry, DETAIL[mode]);
        }
      }
      if (mode === "standard" && optimized.normal.length > 0) {
        // Its shadow is drawn from an even lighter copy, which only the light can see
        const shadow = new THREE.Mesh(
          thinOut(optimized.normal[0].geometry, SHADOW_DETAIL),
          new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })
        );
        shadow.geometry.deleteAttribute("color");
        shadow.name = SHADOW_ONLY;
        sceneMeshes.push(shadow);
      }
      meshes.push(sceneMeshes.map((mesh) => mesh.toJSON()));
    }

    let transfer = prepareTransfer(meshes);
    resolve(meshes, transfer);
  });
};
