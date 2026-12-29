// Copyright (c) 2021-2026 Littleton Robotics
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { GLTF, GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Config3dField } from "../../../CheeseScopeAssets";
import type { GraphicsMode } from "../../../Preferences";
import { rotationSequenceToQuaternion } from "../../../geometry";
import optimizeGeometries from "../OptimizeGeometries";
import { makeCopies, pushOut } from "./makeCopies";
import { PackedMesh, packMesh } from "./pack";
import takeOutHives from "./takeOutHives";

/** There are 60 balls: one across the field is a dozen dots, and gets by with less than anything else (m, see levels.ts). */
const FAR_BALL = 0.007;

export type PackedField = {
  field: PackedMesh[];
  stagedPieces: PackedMesh[];
  /** The balls, by name. */
  pieces: { [name: string]: PackedMesh[] };
  /** The HIVEs, on their own so that they can tip. */
  hives: { [alliance: string]: PackedMesh[] };
};

self.onmessage = (event) => {
  // WORKER SETUP
  self.onmessage = null;
  let { id, payload } = event.data;
  function resolve(result: any, transfer: Transferable[]) {
    // @ts-expect-error
    self.postMessage({ id: id, payload: result }, transfer);
  }

  // MAIN LOGIC

  const fieldConfig: Config3dField = payload.fieldConfig;
  const mode: GraphicsMode = payload.mode;

  const transfer: Transferable[] = [];
  const pack = (meshes: THREE.Mesh[]) => meshes.map((mesh) => packMesh(mesh, transfer));
  const copies = (meshes: THREE.Mesh[], more: Parameters<typeof makeCopies>[2] = {}) =>
    pack(makeCopies(meshes, mode, more));
  const result: PackedField = { field: [], stagedPieces: [], pieces: {}, hives: {} };
  const gltfLoader = new GLTFLoader();
  Promise.all([
    gltfLoader.loadAsync(fieldConfig.path),
    ...fieldConfig.gamePieces.map((_, index) =>
      gltfLoader.loadAsync(fieldConfig.path.slice(0, -4) + "_" + index.toString() + ".glb")
    )
  ]).then((gltfs) => {
    let gltfScenes = (gltfs as GLTF[]).map((gltf) => gltf.scene);
    if (fieldConfig === undefined) return;
    let loadCount = 0;
    gltfScenes.forEach(async (scene, index) => {
      // Add to scene
      if (index === 0) {
        let stagedPieces = new THREE.Group();
        fieldConfig.gamePieces.forEach((gamePieceConfig) => {
          gamePieceConfig.stagedObjects.forEach((stagedName) => {
            let stagedObject = scene.getObjectByName(stagedName);
            if (stagedObject !== undefined) {
              let rotation = stagedObject.getWorldQuaternion(new THREE.Quaternion());
              let position = stagedObject.getWorldPosition(new THREE.Vector3());
              stagedObject.removeFromParent();
              stagedObject.rotation.setFromQuaternion(rotation);
              stagedObject.position.copy(position);
              stagedPieces.add(stagedObject);
            }
          });
        });

        stagedPieces.rotation.setFromQuaternion(rotationSequenceToQuaternion(fieldConfig.rotations));
        stagedPieces.position.set(...fieldConfig.position);
        const staged = optimizeGeometries(stagedPieces, mode, false);
        result.stagedPieces = copies(
          [staged.normal[0], staged.transparent[0], staged.carpet[0]].filter((mesh) => mesh !== undefined)
        );

        const turn = new THREE.Matrix4().compose(
          new THREE.Vector3(...fieldConfig.position),
          rotationSequenceToQuaternion(fieldConfig.rotations),
          new THREE.Vector3(1, 1, 1)
        );
        for (const [alliance, hive] of Object.entries(takeOutHives(scene, turn))) {
          const parts = optimizeGeometries(hive, mode, true, undefined, true);
          // The plates for the tags get pictures: every corner stays
          result.hives[alliance] = [
            ...copies([...parts.normal, ...parts.metal, ...parts.transparent], { hidden: true }),
            ...pack(parts.aprilTags)
          ];
        }

        scene.rotation.setFromQuaternion(rotationSequenceToQuaternion(fieldConfig.rotations));
        scene.position.set(...fieldConfig.position);
        const parts = optimizeGeometries(scene, mode, true, 1, true);
        result.field = [
          ...copies([...parts.normal, ...parts.metal, ...parts.transparent, ...parts.carpet]),
          ...pack([...parts.sign.map((mesh) => pushOut(mesh, mode)), ...parts.aprilTags])
        ];
      } else {
        let gamePieceConfig = fieldConfig.gamePieces[index - 1];
        scene.rotation.setFromQuaternion(rotationSequenceToQuaternion(gamePieceConfig.rotations));
        scene.position.set(...gamePieceConfig.position);
        const [mesh] = optimizeGeometries(scene, mode, false).normal;
        if (mesh !== undefined) result.pieces[gamePieceConfig.name] = copies([mesh], { coarser: [FAR_BALL] });
      }

      if (++loadCount === gltfScenes.length) resolve(result, transfer);
    });
  });
};
