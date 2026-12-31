// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import type { GraphicsMode } from "../../../Preferences";
import { SUN } from "../world/heaven";

/** From the same side as the world's sun, but higher up so shadows stay near what casts them. */
const KEY = new THREE.Vector3(SUN.x, SUN.y, SUN.z * 2).normalize();
/** Shadows reach this far from the middle (m): of the field, or of the wheel of cheese behind the main menu. The closer, the sharper. */
const SHADOW_REACH = { field: 3.4, stage: 0.85 };

/**
 * Every light on the field: the sun with its shadows, a violet and a green one from low down so edges stand out from the
 * dark sky, soft floodlights above, and the lamps around the field (Lamps.ts draws them). What isn't lit directly gets
 * light from the picture of the world (surfaces.ts).
 *
 * @param zUp The field's frame.
 * @returns The sun.
 */
export function addLights(scene: THREE.Scene, zUp: THREE.Object3D, mode: GraphicsMode): THREE.DirectionalLight {
  const plain = mode === "low-power";
  // Lilac from the sky, warm from the floor. Kept low so the sun has contrast
  const sky = new THREE.HemisphereLight(0xe0d4ff, 0x7a5f74, plain ? 2.6 : 0.45);
  sky.position.set(0, 1, 0);
  scene.add(sky);

  const sun = new THREE.DirectionalLight(0xffdcb0, plain ? 4.2 : 5);
  sun.position.copy(KEY).multiplyScalar(8);
  const rim = new THREE.DirectionalLight(0x8f78ff, plain ? 2.4 : 3.6);
  rim.position.set(-KEY.x, -KEY.y, 0.45).multiplyScalar(8);
  zUp.add(sun, sun.target, rim, rim.target);
  if (plain) return sun;

  // The team's green, from the side
  const edge = new THREE.DirectionalLight(0x4dffa0, 1.3);
  edge.position.set(KEY.y, -KEY.x, 0.3).multiplyScalar(8);
  zUp.add(edge, edge.target);

  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(mode === "cinematic" ? 4096 : 3072);
  sun.shadow.bias = -0.0004;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 16;
  aimSun(sun, "field");

  // The strings of bulbs on the long sides, and each end in its alliance's color
  const glow = (color: number, strength: number, reach: number, at: [number, number, number]) => {
    const light = new THREE.PointLight(color, strength, reach);
    light.position.set(...at);
    zUp.add(light);
  };
  glow(0xffb866, 6, 5.5, [0, -3.2, 1.9]);
  glow(0xffb866, 6, 5.5, [0, 3.2, 1.9]);
  glow(0xff2a1c, 4, 4.2, [-2.7, 0, 0.7]);
  glow(0x1f55ff, 4, 4.2, [2.7, 0, 0.7]);
  // Floodlights over the two halves: the field is the brightest place there is
  glow(0xfff0dc, 5, 6.5, [-1, 0, 2.6]);
  glow(0xfff0dc, 5, 6.5, [1, 0, 2.6]);
  return sun;
}

/** What the sun's shadows have to cover from now on. */
export function aimSun({ shadow }: THREE.DirectionalLight, at: keyof typeof SHADOW_REACH) {
  const reach = SHADOW_REACH[at];
  shadow.radius = (0.045 * SHADOW_REACH.field) / reach; // How quickly a shadow gets softer (film.ts)
  shadow.normalBias = at === "field" ? 0.014 : 0.008;
  const view = shadow.camera;
  view.left = view.bottom = -reach;
  view.right = view.top = reach;
  view.updateProjectionMatrix();
}
