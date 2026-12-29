// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * What the team left standing around on the moon: its cart with a laptop and tools, spare tiles and wheels, a work light, and a
 * few crates to sit on. Far enough out that no camera ever looks past it.
 *
 * Seen from in front of the cart: u = to the right, v = up, w = toward you, meters.
 */

import * as THREE from "three";
import { TEAM } from "../../../team";
import { Color, Parts, hex } from "./Parts";
import { milkCrate, standing } from "./Shop";
import { PIT, makeRandom } from "./layout";
import { CELLS } from "./sheet";

const GREEN: Color = hex(TEAM.green);
const PURPLE: Color = hex(TEAM.purple);
const STEEL: Color = hex("#b4b8c0");
const DARK: Color = hex("#23202b");
const WOOD: Color = hex("#b98249");
const GOLD: Color = hex("#ffd348");
const FOAM: Color = hex("#6f7178");

const LYING = new THREE.Euler(0, 0, Math.PI / 2);

export function makePit(painted: THREE.Material, lit: THREE.Material): THREE.Group {
  const parts = new Parts();
  const lights = new Parts();
  parts.frame = lights.frame = standing(PIT);
  const random = makeRandom(1199);

  // The cart
  for (const u of [-0.57, 0.57])
    for (const w of [-0.24, 0.24]) {
      parts.box(STEEL, [u - 0.016, u + 0.016], [0.08, 0.92], [w - 0.016, w + 0.016]);
      parts.can(DARK, [u, 0.042, w], 0.042, 0.03, 12, LYING);
    }
  for (const v of [0.16, 0.52]) {
    parts.box(hex("#8d9098"), [-0.585, 0.585], [v, v + 0.02], [-0.255, 0.255]);
    parts.box(STEEL, [-0.585, 0.585], [v, v + 0.05], [0.245, 0.26]);
  }
  parts.box(WOOD, [-0.62, 0.62], [0.92, 0.96], [-0.28, 0.28]);
  // Its back, with tools on hooks and the team's number
  parts.box(hex("#3d2f63"), [-0.6, 0.6], [0.96, 1.52], [-0.28, -0.262]);
  parts.box(STEEL, [-0.615, 0.615], [1.5, 1.53], [-0.29, -0.25]);
  parts.sheet(CELLS.number, [-0.2, 0.2], [1.33, 1.47], -0.258);
  const tool = (u: number, long: number, grip: Color, head: number) => {
    parts.rod(STEEL, [u, 1.4 - long * 0.45, -0.24], [u, 1.4, -0.24], 0.007, 6);
    parts.rod(grip, [u, 1.4 - long, -0.24], [u, 1.4 - long * 0.45, -0.24], 0.014, 8);
    if (head > 0) parts.box(STEEL, [u - head, u + head], [1.385, 1.42], [-0.25, -0.23]);
  };
  tool(-0.52, 0.24, GOLD, 0);
  tool(-0.45, 0.27, GREEN, 0);
  tool(-0.38, 0.22, GOLD, 0);
  tool(-0.29, 0.3, PURPLE, 0.024);
  tool(0.3, 0.3, GREEN, 0.05);
  tool(0.42, 0.26, GOLD, 0.02);
  tool(0.51, 0.24, PURPLE, 0);
  parts.add(DARK, new THREE.TorusGeometry(0.075, 0.012, 6, 20).translate(0.06, 1.17, -0.235));

  // A laptop, a gamepad, a mug, and batteries that charge
  parts.box(hex("#4a4654"), [-0.36, -0.02], [0.96, 0.975], [-0.1, 0.13]);
  parts.box(hex("#2d2a35"), [-0.34, -0.04], [0.975, 0.978], [-0.07, 0.03]);
  const back = new THREE.BoxGeometry(0.34, 0.22, 0.01).rotateX(-0.25).translate(-0.19, 1.08, -0.14);
  parts.add(hex("#4a4654"), back);
  const screen = new THREE.PlaneGeometry(0.32, 0.19).rotateX(-0.25).translate(-0.19, 1.082, -0.1335);
  lights.add([1.7, 1.7, 1.7], screen, CELLS.laptop);
  parts.ball(DARK, [0.12, 0.978, 0.13], [0.06, 0.02, 0.034], 12);
  for (const side of [-1, 1]) parts.ball(DARK, [0.12 + side * 0.052, 0.975, 0.155], [0.022, 0.018, 0.04], 10);
  parts.can(PURPLE, [0.24, 1.005, -0.02], 0.036, 0.09, 16);
  parts.can(hex("#3a2115"), [0.24, 1.047, -0.02], 0.03, 0.008, 14);
  parts.box(DARK, [0.34, 0.56], [0.96, 1.02], [-0.18, 0.04]);
  for (const [i, u] of [0.375, 0.45, 0.525].entries()) {
    parts.box(hex("#454a5a"), [u - 0.028, u + 0.028], [1.02, 1.11], [-0.15, -0.02]);
    lights.box(i < 2 ? [0.5, 3.4, 0.6] : [3.4, 1.7, 0.2], [u - 0.007, u + 0.007], [0.985, 0.997], [0.04, 0.043]);
  }

  // Bins with small parts, and what is heavy below them
  for (const [i, color] of [PURPLE, GREEN, GOLD, PURPLE].entries()) {
    const u = -0.42 + i * 0.28;
    parts.box(color, [u - 0.12, u + 0.12], [0.54, 0.6], [0.2, 0.215]);
    parts.box(color, [u - 0.12, u + 0.12], [0.54, 0.7], [-0.16, -0.145]);
    for (const x of [u - 0.12, u + 0.108]) parts.box(color, [x, x + 0.012], [0.54, 0.65], [-0.15, 0.2]);
    for (let k = 0; k < 7; k++)
      parts.can(
        STEEL,
        [u - 0.07 + 0.14 * random(), 0.57 + 0.02 * random(), -0.05 + 0.2 * random()],
        0.016,
        0.05,
        6,
        new THREE.Euler(random() * 3, random() * 3, 0)
      );
  }
  parts.box(DARK, [-0.5, 0.02], [0.18, 0.46], [-0.2, 0.2]);
  for (const v of [0.22, 0.42]) parts.box(STEEL, [-0.505, 0.025], [v, v + 0.012], [0.196, 0.204]);
  for (const u of [-0.38, -0.1]) parts.box(STEEL, [u - 0.02, u + 0.02], [0.3, 0.35], [0.2, 0.208]);
  parts.box(hex("#c98a3e"), [0.12, 0.5], [0.18, 0.38], [-0.18, 0.18]);
  parts.box(GREEN, [0.12, 0.5], [0.25, 0.29], [-0.182, 0.182]);

  // A toolbox next to it, its lid open
  parts.box(PURPLE, [-1.27, -0.77], [0.0, 0.2], [0.1, 0.4]);
  parts.box(hex("#6f4fbd"), [-1.275, -0.765], [0.2, 0.225], [0.095, 0.405]);
  parts.add(PURPLE, new THREE.BoxGeometry(0.5, 0.025, 0.3).rotateX(-1.25).translate(-1.02, 0.36, 0.05));
  parts.box(hex("#c9ccd4"), [-1.24, -0.8], [0.225, 0.232], [0.12, 0.38]);
  for (let i = 0; i < 6; i++)
    parts.rod(
      i % 2 === 0 ? GOLD : STEEL,
      [-1.2 + i * 0.07, 0.24, 0.16],
      [-1.19 + i * 0.07, 0.24, 0.34 - 0.03 * (i % 3)],
      0.012
    );
  for (const u of [-1.17, -0.87]) parts.box(GOLD, [u - 0.022, u + 0.022], [0.15, 0.21], [0.4, 0.412]);

  // Spare tiles, and mecanum wheels on top of them
  for (let i = 0; i < 5; i++) {
    const tile = new THREE.BoxGeometry(0.6, 0.016, 0.6).rotateY(0.09 * Math.sin(i * 2.3));
    const shade = 0.85 + 0.1 * (i % 3);
    parts.add(FOAM.map((c) => c * shade) as Color, tile.translate(0.98, 0.012 + i * 0.019, 0.1));
  }
  mecanumWheel(parts, new THREE.Vector3(0.86, 0.145, 0.0), new THREE.Euler(Math.PI / 2, 0, 0.4), 1);
  mecanumWheel(parts, new THREE.Vector3(1.09, 0.145, 0.13), new THREE.Euler(Math.PI / 2, 0, 1.1), -1);
  mecanumWheel(parts, new THREE.Vector3(1.0, 0.185, 0.045), new THREE.Euler(1.15, 0.3, 0.2), 1);

  // Somewhere to sit
  milkCrate(parts, GREEN, -0.55, 0.0, 0.95);
  parts.box(PURPLE, [-0.71, -0.39], [0.31, 0.34], [0.79, 1.11]);
  milkCrate(parts, PURPLE, 0.28, 0.0, 1.18);

  // The work light
  const [hu, hv, hw] = [1.62, 1.72, -0.3];
  for (const a of [0.3, 2.4, 4.5])
    parts.rod(DARK, [hu, 0.85, hw], [hu + 0.36 * Math.cos(a), 0.0, hw + 0.36 * Math.sin(a)], 0.012);
  parts.rod(STEEL, [hu, 0.7, hw], [hu, hv, hw], 0.014, 8);
  const aim = new THREE.Euler(0.55, -0.75, 0, "YXZ");
  const turned = (geometry: THREE.BufferGeometry) =>
    geometry.applyQuaternion(new THREE.Quaternion().setFromEuler(aim)).translate(hu, hv, hw);
  parts.add(GOLD, turned(new THREE.BoxGeometry(0.34, 0.24, 0.07)));
  lights.add([6.0, 5.0, 3.6], turned(new THREE.PlaneGeometry(0.29, 0.19).translate(0, 0, 0.037)));

  const group = new THREE.Group();
  const body = parts.mesh(painted, (_, [, , up]) => (up < -0.3 ? 0.5 : 1));
  group.add(body, lights.mesh(lit));
  return group;
}

/** Rollers all around, at 45 degrees. */
function mecanumWheel(parts: Parts, at: THREE.Vector3, turn: THREE.Euler, hand: 1 | -1) {
  const place = new THREE.Matrix4().compose(
    at,
    new THREE.Quaternion().setFromEuler(turn),
    new THREE.Vector3(1.6, 1.6, 1.6)
  );
  const add = (color: Color, geometry: THREE.BufferGeometry) => parts.add(color, geometry.applyMatrix4(place));
  for (const x of [-0.019, 0.019])
    add(STEEL, new THREE.CylinderGeometry(0.041, 0.041, 0.003, 18).rotateZ(Math.PI / 2).translate(x, 0, 0));
  add(DARK, new THREE.CylinderGeometry(0.018, 0.018, 0.04, 12).rotateZ(Math.PI / 2));
  for (let i = 0; i < 10; i++) {
    const roller = new THREE.SphereGeometry(1, 8, 6).scale(0.027, 0.0085, 0.0085).rotateY((hand * Math.PI) / 4);
    add(PURPLE, roller.translate(0, 0.041, 0).rotateX((i / 10) * Math.PI * 2));
  }
}
