// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** What is where on the moon. Field frame, meters. */

/** Half the width of the square around the field with a sharp picture of the ground, and of the coarse one of all of it. */
export const NEAR = 16;
export const FAR = 132;
/** Pools of molten cheese: x, y, radius. One across from each alliance's drivers, one under the planet. */
export const POOLS: [number, number, number][] = [
  [7.6, 9.6, 2.9],
  [-11.8, -0.8, 2.5],
  [12.0, 2.4, 2.2],
  [-2.6, -11.6, 2.2]
];
/** A river of it, from the big fall in the hills to the pool under the planet: x, y, half its width. */
export const RIVER: [number, number, number][] = [
  [7.6, 9.6, 0.55],
  [4.6, 14.6, 0.5],
  [0.4, 18.6, 0.6],
  [-3.4, 24.2, 0.8],
  [-10.5, 31.5, 1.1],
  [-15.5, 43.0, 1.6],
  [-24.0, 58.0, 2.4],
  [-35.0, 76.0, 3.4],
  [-52.0, 97.0, 6.0]
];
/** The corner store: its middle, and the way its front faces (rad). */
export const SHOP = { x: -5.5, y: 9.7, turn: -0.92, width: 5.4, depth: 3.6, height: 3.3 };
/** How the store's front is cut (m from its middle, seen from the street): the windows, the door, and how high they are. */
export const FRONT = {
  windows: [
    [-2.38, 0.12],
    [1.36, 2.38]
  ] as [number, number][],
  door: [0.26, 1.22] as [number, number],
  sill: 0.5,
  lintel: 2.28,
  walk: 0.12
};
/** The vent on its roof steams: x, y, z. */
export const VENT: [number, number, number] = [
  SHOP.x - 0.6 * Math.cos(SHOP.turn) - 0.35 * Math.sin(SHOP.turn),
  SHOP.y - 0.6 * Math.sin(SHOP.turn) + 0.35 * Math.cos(SHOP.turn),
  4.0
];
/** The team's things (Pit.ts) and the store's rover: the middle, and the way each faces (rad). The ground is flat there. */
export const PIT = { x: 5.9, y: 5.7, turn: -2.24 };
export const ROVER = { x: -7.75, y: 5.2, turn: -0.1 };
const FLAT_AROUND = 1.5;
export const FLAT: [number, number, number][] = [
  [PIT.x, PIT.y, FLAT_AROUND],
  [ROVER.x, ROVER.y, FLAT_AROUND]
];
/** What stands there and throws a shadow: x, y, the way it faces, half as deep, half as wide, how high (m). */
export const BLOCKS: [number, number, number, number, number, number][] = [
  [SHOP.x, SHOP.y, SHOP.turn, SHOP.depth / 2, SHOP.width / 2, SHOP.height],
  ...onSpot(PIT, [
    [0, 0, 0.27, 0.6, 0.95],
    [0.25, -1.02, 0.2, 0.26, 0.42],
    [0.1, 0.98, 0.31, 0.31, 0.11],
    [0.95, -0.55, 0.17, 0.17, 0.3]
  ]),
  ...onSpot(ROVER, [[0, 0, 0.55, 0.36, 0.62]])
];
/** The same, from the middle of a spot: forward, to the right, half as deep, half as wide, how high. */
function onSpot(at: { x: number; y: number; turn: number }, list: [number, number, number, number, number][]) {
  const [c, s] = [Math.cos(at.turn), Math.sin(at.turn)];
  return list.map(([w, u, deep, wide, high]): [number, number, number, number, number, number] => [
    at.x + c * w - s * u,
    at.y + s * w + c * u,
    at.turn,
    deep,
    wide,
    high
  ]);
}
/** The ground is level around the field, this far out from its middle. */
export const LEVEL: [number, number] = [5.0, 4.2];
export const GROUND_Z = -0.03;

/** How far from the edge of the molten cheese (m, less than 0 = in it). The shader's own edge is wavier. */
export function toPool(x: number, y: number): number {
  let nearest = Infinity;
  for (const [px, py, r] of POOLS) nearest = Math.min(nearest, Math.hypot(x - px, y - py) - r);
  for (let i = 1; i < RIVER.length; i++) {
    const [ax, ay, aw] = RIVER[i - 1];
    const [bx, by, bw] = RIVER[i];
    const t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2);
    const s = Math.max(0, Math.min(1, t));
    nearest = Math.min(nearest, Math.hypot(x - ax - s * (bx - ax), y - ay - s * (by - ay)) - aw - s * (bw - aw));
  }
  return nearest;
}

/** Always the same "random" numbers, so the moon looks the same every time. */
export function makeRandom(seed: number): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
