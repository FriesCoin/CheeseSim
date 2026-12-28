// Copyright (c) 2021-2026 Littleton Robotics
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import type { Config3d_Rotation } from "./CheeseScopeAssets";

/** Meters (x, y, z). */
export type Translation3d = [number, number, number];
/** Quaternion (w, x, y, z). */
export type Rotation3d = [number, number, number, number];
export type Pose3d = { translation: Translation3d; rotation: Rotation3d };

/** Converts a rotation sequence (applied in order, about fixed axes) to a quaternion. */
export function rotationSequenceToQuaternion(rotations: Config3d_Rotation[]): THREE.Quaternion {
  const quaternion = new THREE.Quaternion();
  const axes = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
  rotations.forEach(({ axis, degrees }) => {
    quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axes[axis], (degrees * Math.PI) / 180));
  });
  return quaternion;
}

export function rotation3dToQuaternion(input: Rotation3d): THREE.Quaternion {
  return new THREE.Quaternion(input[1], input[2], input[3], input[0]);
}

export function quaternionToRotation3d(input: THREE.Quaternion): Rotation3d {
  return [input.w, input.x, input.y, input.z];
}
