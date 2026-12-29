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
