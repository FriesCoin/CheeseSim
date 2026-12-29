// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The camera of the main menu's own scene (MenuStage.ts): your robot on its wheel of cheese, to the right of the menu, with the
 * planet behind it. Every page of the menu has its own place to look from, and it moves on from one to the other.
 */

import * as THREE from "three";
import type { Field3dStage } from "../Field3dRenderer";

/** World frame: Y up, the audience toward -Z, the planet toward +Z. The robot stands in the middle. */
type View = {
  /** From which side (deg, 0 = the audience's, + = from further to the right), how far up, and from how far (m). */
  side: number;
  up: number;
  far: number;
  /** How high up it looks (m), and the angle it sees (deg). */
  at: number;
  fov: number;
};

const VIEWS: Record<string, View> = {
  main: { side: -1, up: 6.5, far: 3.6, at: 0.15, fov: 27 },
  match: { side: -4, up: 4.5, far: 3.0, at: 0.17, fov: 27 },
  practice: { side: 0, up: 7.5, far: 3.0, at: 0.16, fov: 27 },
  tools: { side: 1, up: 8.5, far: 2.8, at: 0.14, fov: 27 },
  settings: { side: -3, up: 4, far: 4.8, at: 0.2, fov: 27 }
};
/** The wheel is this wide, with a little room next to it (m). */
const WHEEL = 1.36;
/** How quickly it gets to another page's place (1/s), and when it is there. */
const EASE = 2.6;
const THERE = 0.002;
const DEG = Math.PI / 180;

export default class MenuCamera {
  private now: View | null = null;

  /**
   * Puts the camera there.
   * @returns whether it is still on its way
   */
  update(camera: THREE.PerspectiveCamera, { page, aside }: Field3dStage, seconds: number): boolean {
    const wanted = VIEWS[page] ?? VIEWS.main;
    const t = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 1 - Math.exp(-EASE * seconds);
    if (this.now === null) this.now = { ...wanted };
    let moving = false;
    for (const key of Object.keys(wanted) as (keyof View)[]) {
      const left = wanted[key] - this.now[key];
      this.now[key] += Math.abs(left) < THERE ? left : left * t;
      if (Math.abs(left) >= THERE) moving = true;
    }
    const { side, up, at, fov } = this.now;

    camera.fov = fov;
    // The free part of the picture is right of the menu. All of the wheel has to fit into it
    const half = Math.tan((fov * DEG) / 2) * camera.aspect;
    const far = Math.max(this.now.far, WHEEL / (2 * half * Math.max(0.3, 1 - aside)));
    const a = side * DEG;
    const e = up * DEG;
    camera.position.set(-Math.sin(a) * Math.cos(e) * far, at + Math.sin(e) * far, -Math.cos(a) * Math.cos(e) * far);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, at, 0);
    // Looking past it on the left puts it in the middle of that part
    camera.rotateOnWorldAxis(camera.up, Math.atan(half * aside));
    camera.updateProjectionMatrix();
    return moving;
  }
}
