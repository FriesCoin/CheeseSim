// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Camera views that move by themselves: behind the robot, straight down on it, the drivers' own, and the audience's broadcast camera. */

import * as THREE from "three";

/** Camera numbers, next to the ones in Field3dRendererImpl's CameraIndex. */
export const BEHIND_ROBOT = -11;
export const FROM_ABOVE = -12;
export const BROADCAST = -13;

export const DRIVER = { blue: -14, red: -15 };

/** Where the drivers stand: behind their own wall (-1 = blue's, +X there is world -X), so far to the right of its middle (m). */
const DRIVERS: Record<number, { wall: 1 | -1; right: number }> = {
  [DRIVER.blue]: { wall: -1, right: 0 },
  [DRIVER.red]: { wall: 1, right: 0 },
  [-4]: { wall: -1, right: -0.6 },
  [-5]: { wall: -1, right: 0.6 },
  [-6]: { wall: 1, right: -0.6 },
  [-7]: { wall: 1, right: 0.6 }
};

export function isFollowCamera(index: number): boolean {
  return index in DRIVERS || (index <= BEHIND_ROBOT && index >= BROADCAST);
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
      eye.copy(place).addScaledVector(ahead, -1.6).setY(1.05);
      at.copy(place).addScaledVector(ahead, 0.35).setY(0.36);
    } else if (index === FROM_ABOVE) {
      // The whole field fits; it leans a little toward the robot, if there is room for that beside a dashboard
      at.copy(place).multiplyScalar(0.12).setY(0);
      at.x *= Math.max(0, Math.min(1, (camera.aspect - 0.6) / 0.6));
      eye.copy(at).setY(4.9 * Math.max(1, Math.min(1.6, 0.6 / camera.aspect)));
    } else if (index in DRIVERS) {
      // Square to the field, and as far back as it takes to see the whole near wall however narrow the window is
      const { wall, right } = DRIVERS[index];
      const wide = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
      const back = Math.max(1.7, Math.min(4.5, 1.75 / wide - 0.65));
      eye.set(wall * (1.83 + back), 1.35 + 0.42 * back, wall * right);
      at.set(wall * 0.55, 0.35, wall * right);
    } else {
      // Beside the audience, sliding along with the action and closing in on it
      at.copy(place).multiplyScalar(0.6).setY(0.72);
      eye.set(place.x * 0.45, 2.1, -4.3 + place.z * 0.2);
    }

    const fresh = index !== this.index;
    this.index = index;
    const step = fresh ? 1 : 1 - Math.exp(-(EASE[index] ?? 9) * Math.min(0.1, seconds));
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
