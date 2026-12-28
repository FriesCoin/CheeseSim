// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Camera views that move by themselves: behind the robot, straight down on it, and the audience's broadcast camera. */

import * as THREE from "three";

/** Camera numbers, next to the ones in Field3dRendererImpl's CameraIndex. */
export const BEHIND_ROBOT = -11;
export const FROM_ABOVE = -12;
export const BROADCAST = -13;

export function isFollowCamera(index: number): boolean {
  return index <= BEHIND_ROBOT && index >= BROADCAST;
}

/** How quickly the camera closes in on where it wants to be (1/s). */
const EASE = { [BEHIND_ROBOT]: 5, [FROM_ABOVE]: 9, [BROADCAST]: 2.6 } as Record<number, number>;
const UP = new THREE.Vector3(0, 1, 0);
/** Seen from above, up on the screen is away from the audience. */
const AWAY = new THREE.Vector3(0, 0, 1);
/** Closer than this to where it is going (m), the camera has arrived. */
const ARRIVED = 0.0005;

export default class FollowCamera {
  private eye = new THREE.Vector3();
  private at = new THREE.Vector3();
  private index = 0;

  /**
   * Moves the camera one frame on. World frame: Y up, the audience toward -Z.
   * @returns false once it has arrived: nothing needs drawing again until the robot moves.
   */
  update(camera: THREE.PerspectiveCamera, index: number, robot: THREE.Object3D | null, seconds: number): boolean {
    const place = robot?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3();
    const ahead = new THREE.Vector3(1, 0, 0);
    if (robot !== null) ahead.applyQuaternion(robot.getWorldQuaternion(new THREE.Quaternion()));
    ahead.setY(0).normalize();

    const eye = new THREE.Vector3();
    const at = new THREE.Vector3();
    if (index === BEHIND_ROBOT) {
      eye.copy(place).addScaledVector(ahead, -1.55).setY(1.15);
      at.copy(place).addScaledVector(ahead, 0.35).setY(0.2);
    } else if (index === FROM_ABOVE) {
      // The whole field fits; it leans a little toward the robot, if there is room for that beside a dashboard
      at.copy(place).multiplyScalar(0.12).setY(0);
      at.x *= Math.max(0, Math.min(1, (camera.aspect - 0.6) / 0.6));
      eye.copy(at).setY(4.9 * Math.max(1, Math.min(1.6, 0.6 / camera.aspect)));
    } else {
      // Beside the audience, sliding along with the action and closing in on it
      at.copy(place).multiplyScalar(0.6).setY(0.5);
      eye.set(place.x * 0.45, 2.1, -4.3 + place.z * 0.2);
    }

    const fresh = index !== this.index;
    this.index = index;
    const step = fresh ? 1 : 1 - Math.exp(-EASE[index] * Math.min(0.1, seconds));
    this.eye.lerp(eye, step);
    this.at.lerp(at, step);
    camera.position.copy(this.eye);
    camera.up.copy(index === FROM_ABOVE ? AWAY : UP);
    camera.lookAt(this.at);
    camera.up.copy(UP);
    return this.eye.distanceTo(eye) > ARRIVED || this.at.distanceTo(at) > ARRIVED;
  }

  /** Another view is in use: the next time this one is, it starts where it should be. */
  leave() {
    this.index = 0;
  }
}
