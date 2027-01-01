// Copyright (c) 2021-2026 Littleton Robotics
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { GLTF, GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Config3dRobot } from "../../../CheeseSimAssets";
import type { GraphicsMode } from "../../../Preferences";
import { rotationSequenceToQuaternion } from "../../../geometry";
import optimizeGeometries from "../OptimizeGeometries";
import { FINE } from "../layers";
import cutRollers from "./cutRoller";
import Daylight, { Underneath, findAxle } from "./daylight";
import { makeCopies } from "./makeCopies";
import { PackedMesh, packMesh } from "./pack";

export type PackedRobot = {
  /** The body, then each moving part. */
  parts: PackedMesh[][];
  /** The floor under it (null = it isn't a robot's size). */
  underneath: Underneath | null;
  /**
   * Parts cut out of the body, which turn on their own axles: their places in `parts`, the part whose turning they copy,
   * and a point on the axle.
   */
  rollers: { part: number; driver: number; axle: [number, number, number] }[];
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

  const robotConfig: Config3dRobot = payload.robotConfig;
  const mode: GraphicsMode = payload.mode;
  /** The body, then each moving part. */
  const parts: THREE.Mesh[][] = [];
  const transfer: Transferable[] = [];

  const gltfLoader = new GLTFLoader();
  Promise.all([
    gltfLoader.loadAsync(robotConfig.path),
    ...robotConfig.components.map((_, index) =>
      gltfLoader.loadAsync(robotConfig.path.slice(0, -4) + "_" + index.toString() + ".glb")
    )
  ]).then((gltfs) => {
    let gltfScenes = (gltfs as GLTF[]).map((gltf) => gltf.scene);
    // Its file is empty: what it shows is taken out of the body, before that is put together. The first axle goes in it,
    // the others become parts after the last one
    const rollers: PackedRobot["rollers"] = [];
    const cut = robotConfig.components.findIndex((component) => (component as { cutFromBody?: boolean }).cutFromBody);
    if (cut >= 0) {
      cutRollers(gltfScenes[0]).forEach(({ group, axle }, i) => {
        const part = i === 0 ? cut + 1 : gltfScenes.length;
        if (i === 0) gltfScenes[part].add(group);
        else gltfScenes.push(group);
        rollers.push({ part, driver: cut + 1, axle });
      });
      console.log("Intake axles found in " + robotConfig.name + ": " + rollers.length);
    }
    for (let index = 0; index < gltfScenes.length; index++) {
      let scene = gltfScenes[index];
      if (index === 0) {
        scene.rotation.setFromQuaternion(rotationSequenceToQuaternion(robotConfig!.rotations));
        scene.position.set(...robotConfig!.position);
      }

      let optimized = optimizeGeometries(scene, mode, !robotConfig.disableSimplification);
      const solid = [optimized.normal[0], optimized.metal[0], optimized.carbon[0], optimized.transparent[0]];
      const sceneMeshes = makeCopies(
        solid.filter((mesh) => mesh !== undefined),
        mode,
        { hidden: true }
      );
      for (const mesh of optimized.pictures) {
        if (mode !== "low-power") mesh.layers.set(FINE);
        sceneMeshes.push(mesh);
      }
      // Tag plates (e.g. the sim's HIVE models) stay separate so RobotManager can give them real AprilTags
      sceneMeshes.push(...optimized.aprilTags);
      parts.push(sceneMeshes);
    }

    // Where the parts are at rest
    const whole = new THREE.Matrix4();
    const rest = new THREE.Matrix4().compose(
      new THREE.Vector3(...robotConfig.position),
      rotationSequenceToQuaternion(robotConfig.rotations),
      new THREE.Vector3(1, 1, 1)
    );
    // The copies for the shadow are fine enough to tell what is in the way
    const rough = parts.map((meshes, i) => {
      const shadow = meshes.filter((mesh) => mesh.name === "shadow");
      const those = shadow.length > 0 ? shadow : meshes.filter((mesh) => mesh.userData.detail !== undefined);
      return those.map(({ geometry }) => ({ geometry, rest: i === 0 ? whole : rest }));
    });
    // Wheels only spin: they are always there
    const axles = rough.map((solids, i) => (i === 0 || solids.length === 0 ? null : findAxle(solids)));
    const daylight = Daylight.in(
      rough.flatMap((solids, i) => solids.map((s) => ({ ...s, moves: i > 0 && axles[i] === null })))
    );
    if (daylight !== null)
      parts.forEach((meshes, i) => {
        if (meshes.length === 0) return;
        const moves = i === 0 ? null : axles[i] ?? Daylight.in(rough[i], false);
        for (const mesh of meshes)
          if (mesh.userData.detail !== undefined)
            mesh.geometry = daylight.put(mesh.geometry, i === 0 ? whole : rest, moves, mesh.userData.detail);
      });
    const underneath = daylight?.underneath() ?? null;
    if (underneath !== null) transfer.push(underneath.data.buffer);
    const packed: PackedRobot = {
      parts: parts.map((meshes) => meshes.map((mesh) => packMesh(mesh, transfer))),
      underneath,
      rollers
    };
    resolve(packed, transfer);
  });
};
