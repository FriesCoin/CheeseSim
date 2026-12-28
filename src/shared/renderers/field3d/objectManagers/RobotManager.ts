// Copyright (c) 2021-2026 Littleton Robotics
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import WorkerManager from "../../../../hub/WorkerManager";
import type { GraphicsMode } from "../../../Preferences";
import {
  Pose3d,
  quaternionToRotation3d,
  rotation3dToQuaternion,
  rotationSequenceToQuaternion
} from "../../../geometry";
import type { Field3dRobot } from "../../Field3dRenderer";
import { applyAprilTagPlate, isAprilTagPlate } from "../FtcFieldDetail";
import ObjectManager, { SHADOW_ONLY } from "../ObjectManager";
import ResizableInstancedMesh from "../ResizableInstancedMesh";

/** Draws a robot model (or a HIVE bar) and its moving parts. */
export default class RobotManager extends ObjectManager<Field3dRobot> {
  /** The body, then each moving part. */
  private meshes: ResizableInstancedMesh[] = [];
  private loadingCounter = 0;
  private shouldLoadNewModel = false;
  private isLoading = false;
  private hasNewAssets = false;
  private lastModel = "";
  private dummyConfigPose = new THREE.Object3D();
  private dummyUserPose = new THREE.Group().add(this.dummyConfigPose);
  private dummyRobotPose = new THREE.Group().add(this.dummyUserPose);

  constructor(
    root: THREE.Object3D,
    materialSpecular: THREE.Color,
    materialShininess: number,
    mode: GraphicsMode,
    requestRender: () => void,
    private loadingStart: () => void,
    private loadingEnd: () => void
  ) {
    super(root, materialSpecular, materialShininess, mode, requestRender);
  }

  dispose(): void {
    this.loadingCounter++; // Drop a model that is still loading
    if (this.isLoading) this.loadingEnd();
    this.isLoading = false;
    this.meshes.forEach((mesh) => mesh.dispose());
    this.meshes = [];
  }

  newAssets() {
    this.hasNewAssets = true;
  }

  getModel(): string {
    return this.lastModel;
  }

  setObjectData(object: Field3dRobot): void {
    const robotConfig = window.assets?.robots.find((robotData) => robotData.name === object.model);

    // Load new robot model
    if (object.model !== this.lastModel || this.hasNewAssets) {
      this.shouldLoadNewModel = true;
      this.lastModel = object.model;
      this.hasNewAssets = false;
    }
    if (this.shouldLoadNewModel && !this.isLoading) {
      this.shouldLoadNewModel = false;
      this.meshes.forEach((mesh) => mesh.dispose());
      this.meshes = [];
      if (robotConfig !== undefined) {
        const loadingCounter = ++this.loadingCounter;
        this.loadingStart();
        this.isLoading = true;
        WorkerManager.request("../bundles/loadRobot.js", {
          robotConfig: robotConfig,
          mode: this.mode,
          materialSpecular: this.materialSpecular.toArray(),
          materialShininess: this.materialShininess
        }).then((result: THREE.MeshJSON[][]) => {
          if (loadingCounter !== this.loadingCounter) return; // Another model was chosen
          const loader = new THREE.ObjectLoader();
          this.meshes = result.map((scene) => {
            const meshes = scene.map((json) => loader.parse(json) as THREE.Mesh);
            // Real AprilTags on any tag plates (shared material, so every instance gets them)
            meshes.filter(isAprilTagPlate).forEach((mesh) => applyAprilTagPlate(mesh, this.mode));
            const stand = meshes.some((mesh) => mesh.name === SHADOW_ONLY);
            return new ResizableInstancedMesh(
              this.root,
              meshes,
              meshes.map((mesh) => !stand || mesh.name === SHADOW_ONLY)
            );
          });
          this.requestRender();
          this.loadingEnd();
          this.isLoading = false;
        });
      }
    }
    if (robotConfig === undefined || this.meshes.length === 0) return;

    this.meshes[0].setPoses([object.pose]);
    for (let i = 1; i < this.meshes.length; i++) {
      const component = object.components[i - 1] as Pose3d | undefined;
      this.dummyRobotPose.rotation.setFromQuaternion(rotation3dToQuaternion(object.pose.rotation));
      this.dummyRobotPose.position.set(...object.pose.translation);
      this.dummyUserPose.rotation.setFromQuaternion(rotation3dToQuaternion(component?.rotation ?? [1, 0, 0, 0]));
      this.dummyUserPose.position.set(...(component?.translation ?? [0, 0, 0]));
      // Without a pose, the part stays where the CAD has it
      const zero = robotConfig.components[i - 1];
      const rotations = component === undefined ? robotConfig.rotations : zero.zeroedRotations;
      const position = component === undefined ? robotConfig.position : zero.zeroedPosition;
      this.dummyConfigPose.rotation.setFromQuaternion(rotationSequenceToQuaternion(rotations));
      this.dummyConfigPose.position.set(...position);
      this.meshes[i].setPoses([
        {
          translation: this.dummyConfigPose.getWorldPosition(new THREE.Vector3()).toArray(),
          rotation: quaternionToRotation3d(this.dummyConfigPose.getWorldQuaternion(new THREE.Quaternion()))
        }
      ]);
    }
  }
}
