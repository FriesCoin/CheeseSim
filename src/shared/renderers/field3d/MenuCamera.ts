// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The picture behind the main menu: slow looks at the field, the robot and the store, one after the other. When the menu
 * closes, it flies from there to the camera you play with.
 */

import * as THREE from "three";

/** World frame: Y up, the audience toward -Z, the planet and the store toward +Z (meters). With a robot: from where that stands. */
type Place = [x: number, y: number, z: number];
type Shot = { of: "field" | "robot"; eye: [from: Place, to: Place]; at: [from: Place, to: Place]; fov: number };

const SHOTS: Shot[] = [
  {
    of: "field",
    eye: [
      [2.9, 0.72, -4.6],
      [1.7, 1.15, -5.2]
    ],
    at: [
      [-0.4, 1.05, 0.6],
      [-0.3, 1.0, 0.6]
    ],
    fov: 44
  },
  {
    of: "robot",
    eye: [
      [1.15, 0.42, 0.75],
      [1.3, 0.62, -0.55]
    ],
    at: [
      [0, 0.22, 0],
      [0, 0.2, 0]
    ],
    fov: 38
  },
  {
    of: "field",
    eye: [
      [-3.5, 0.42, -3.2],
      [-2.6, 0.95, -4.0]
    ],
    at: [
      [0.9, 0.95, 0.9],
      [0.8, 0.95, 0.9]
    ],
    fov: 44
  },
  {
    of: "field",
    eye: [
      [1.3, 1.4, 3.8],
      [2.4, 1.5, 4.9]
    ],
    at: [
      [5.3, 1.65, 9.6],
      [5.4, 1.6, 9.6]
    ],
    fov: 40
  }
];
/** One look, and what it takes to fly from the menu to your camera or back (s). */
export const SHOT_SECONDS = 17;
const FLIGHT_SECONDS = 1.5;
/** The menu is on the left: what a look is of stands this far to the right of the middle (share of half the width). */
const ASIDE = 0.34;
/** A window narrower than this for its height has no room beside the menu. */
const WIDE = 1.25;
/** Around the middle of the field, not through it: nothing is flown into. */
const UP = new THREE.Vector3(0, 1, 0);

type Pose = { eye: THREE.Vector3; at: THREE.Vector3; up: THREE.Vector3 };

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = ([a, b]: [Place, Place], t: number) => new THREE.Vector3(...a).lerp(new THREE.Vector3(...b), t);

/** Where this look is from, `t` of the way through it. */
export function shotPose(index: number, t: number, robot: THREE.Object3D | null): Pose {
  const shot = SHOTS[index % SHOTS.length];
  const eye = lerp(shot.eye, t);
  const at = lerp(shot.at, t);
  if (shot.of === "robot" && robot !== null) {
    // Seen from the middle of the field: its back is to a wall
    const place = robot.getWorldPosition(new THREE.Vector3()).setY(0);
    const turn = Math.atan2(-place.z, -place.x);
    for (const point of [eye, at]) point.applyAxisAngle(UP, -turn).add(place);
  }
  return { eye, at, up: UP.clone() };
}

export default class MenuCamera {
  private on = false;
  /** Whose picture it is: 0 = the game's, 1 = the menu's. */
  private share = 0;
  private index = 0;
  private seconds = 0;
  /** Nobody has touched anything for a while: it stands still. */
  still = false;

  /** @param fly Fly there from the game's camera. (Else it is there at once: the app just opened) */
  open(fly: boolean) {
    this.on = true;
    if (!fly) this.share = 1;
    if (this.share === 0) this.index = this.seconds = 0;
  }

  close() {
    this.on = false;
  }

  isActive(): boolean {
    return this.on || this.share > 0;
  }

  /** This look is over: its last picture can dissolve into the first of the next one. */
  isOver(): boolean {
    return this.on && this.share === 1 && this.seconds >= SHOT_SECONDS;
  }

  next(hasRobot: boolean) {
    this.seconds = 0;
    do this.index = (this.index + 1) % SHOTS.length;
    while (SHOTS[this.index].of === "robot" && !hasRobot);
  }

  /** Moves on, and puts the camera there. The game's camera has to have done the same just before. */
  update(camera: THREE.PerspectiveCamera, robot: THREE.Object3D | null, seconds: number) {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!this.still && !reduced) this.seconds += seconds;
    const step = reduced ? 1 : seconds / FLIGHT_SECONDS;
    this.share = Math.max(0, Math.min(1, this.share + (this.on ? step : -step)));

    const menu = shotPose(this.index, Math.min(1, this.seconds / SHOT_SECONDS), robot);
    if (camera.aspect > WIDE) {
      // Looks past it on the left, so that it stands on the right
      const half = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
      menu.at
        .sub(menu.eye)
        .applyAxisAngle(UP, Math.atan(half * ASIDE))
        .add(menu.eye);
    }
    const t = smooth(this.share);
    const pose = t === 1 ? menu : between(gamePose(camera), menu, t);
    camera.position.copy(pose.eye);
    camera.up.copy(pose.up);
    camera.lookAt(pose.at);
    camera.up.copy(UP);
  }

  /** @param game The angle the game's camera sees now (deg). */
  fov(game: number): number {
    return mix(game, SHOTS[this.index].fov, smooth(this.share));
  }
}

function gamePose(camera: THREE.PerspectiveCamera): Pose {
  const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const reach = Math.max(1, Math.min(6, camera.position.length()));
  return {
    eye: camera.position.clone(),
    at: camera.position.clone().addScaledVector(ahead, reach),
    up: UP.clone().applyQuaternion(camera.quaternion)
  };
}

/** Part of the way from one place to the other, around the field. */
function between(a: Pose, b: Pose, t: number): Pose {
  const angle = (v: THREE.Vector3) => Math.atan2(v.x, v.z);
  const out = (v: THREE.Vector3) => Math.hypot(v.x, v.z);
  // From straight above there is no way around: only out and down
  const from = out(a.eye) < 0.6 ? angle(b.eye) : angle(a.eye);
  let turn = angle(b.eye) - from;
  turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
  const way = from + turn * t;
  const r = mix(out(a.eye), out(b.eye), t);
  return {
    eye: new THREE.Vector3(Math.sin(way) * r, mix(a.eye.y, b.eye.y, t), Math.cos(way) * r),
    at: a.at.clone().lerp(b.at, t),
    up: a.up.clone().lerp(b.up, t).normalize()
  };
}
