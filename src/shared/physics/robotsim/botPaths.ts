// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Ways around the field for the other robots (Bots.ts): A* on a grid, then the corners cut off. Sim frame, metres. */

import { BIOBUZZ } from "../GamePresets";
import { IN } from "../RobotConstants";

export type Spot = [x: number, y: number];
type Circle = { x: number; y: number; r: number };
/** Where a robot may go at all. */
export type Allowed = (x: number, y: number) => boolean;
const ANYWHERE: Allowed = () => true;

const CELL = 4 * IN;
const HALF = 72 * IN;
const SIZE = 36;
/** A robot's middle stays this far from anything solid: half its frame, and room to turn a little. */
export const ROOM = 10 * IN;

const middle = (i: number) => -HALF + (i + 0.5) * CELL;

/** Distance from a spot to the nearest solid thing (walls, the HIVE frame's bars, FLOWERs). */
function clearance(x: number, y: number): number {
  let best = Math.min(HALF - Math.abs(x), HALF - Math.abs(y));
  for (const box of BIOBUZZ.obstacles) {
    const dx = Math.max(box.minX - x, 0, x - box.maxX);
    const dy = Math.max(box.minY - y, 0, y - box.maxY);
    best = Math.min(best, Math.hypot(dx, dy));
  }
  return best;
}

const FREE: boolean[] = [];
for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) FREE.push(clearance(middle(i), middle(j)) >= ROOM);

function open(x: number, y: number, others: Circle[], allowed: Allowed): boolean {
  return allowed(x, y) && clearance(x, y) >= ROOM - 0.01 && others.every((o) => Math.hypot(x - o.x, y - o.y) > o.r);
}

/** Nothing in the way of driving straight there. */
export function straight(from: Spot, to: Spot, others: Circle[] = [], allowed = ANYWHERE): boolean {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const steps = Math.ceil(length / 0.05);
  for (let k = 1; k < steps; k++) {
    const f = k / steps;
    if (!open(from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f, others, allowed)) return false;
  }
  return true;
}

/**
 * Corners to drive through, ending at `to`. Both ends may be close to a wall: only the way between them keeps its distance.
 * If there is no way (another robot blocks it), it goes straight and lets the bumpers sort it out.
 */
export function wayTo(from: Spot, to: Spot, others: Circle[] = [], allowed = ANYWHERE): Spot[] {
  if (straight(from, to, others, allowed)) return [to];
  const free = (i: number, j: number) =>
    FREE[j * SIZE + i] &&
    allowed(middle(i), middle(j)) &&
    others.every((o) => Math.hypot(middle(i) - o.x, middle(j) - o.y) > o.r);
  /** The nearest open cell. */
  const enter = ([x, y]: Spot): number => {
    let best = -1;
    let near = Infinity;
    for (let j = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++) {
        const d = Math.hypot(middle(i) - x, middle(j) - y);
        if (d < near && free(i, j)) [near, best] = [d, j * SIZE + i];
      }
    }
    return best;
  };
  const start = enter(from);
  const goal = enter(to);
  if (start < 0 || goal < 0) return [to];
  const guess = (n: number) => Math.hypot((n % SIZE) - (goal % SIZE), Math.floor(n / SIZE) - Math.floor(goal / SIZE));
  const cost = new Float64Array(SIZE * SIZE).fill(Infinity);
  const came = new Int32Array(SIZE * SIZE).fill(-1);
  const done = new Uint8Array(SIZE * SIZE);
  const waiting = [start];
  cost[start] = 0;
  while (waiting.length > 0) {
    let k = 0;
    for (let i = 1; i < waiting.length; i++)
      if (cost[waiting[i]] + guess(waiting[i]) < cost[waiting[k]] + guess(waiting[k])) k = i;
    const n = waiting.splice(k, 1)[0];
    if (n === goal) break;
    if (done[n]) continue;
    done[n] = 1;
    const i = n % SIZE;
    const j = Math.floor(n / SIZE);
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const [a, b] = [i + di, j + dj];
        if ((di === 0 && dj === 0) || a < 0 || b < 0 || a >= SIZE || b >= SIZE || !free(a, b)) continue;
        // Not between two blocked cells that touch at their corners
        if (di !== 0 && dj !== 0 && (!free(i, b) || !free(a, j))) continue;
        const m = b * SIZE + a;
        const c = cost[n] + Math.hypot(di, dj);
        if (c < cost[m]) {
          cost[m] = c;
          came[m] = n;
          waiting.push(m);
        }
      }
    }
  }
  if (goal !== start && came[goal] < 0) return [to];
  const cells: Spot[] = [];
  for (let n = goal; n >= 0; n = came[n]) cells.unshift([middle(n % SIZE), middle(Math.floor(n / SIZE))]);
  // Cut the corners: from each point, straight to the furthest one that can be seen
  const way: Spot[] = [];
  let at = from;
  for (let k = 0; k < cells.length; ) {
    let far = k;
    while (far + 1 < cells.length && straight(at, cells[far + 1], others, allowed)) far++;
    way.push(cells[far]);
    at = cells[far];
    k = far + 1;
  }
  if (way.length > 1 && straight(way[way.length - 2], to, others, allowed)) way.pop();
  return [...way, to];
}
