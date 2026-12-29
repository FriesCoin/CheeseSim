// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import { TILE_OUTLINE } from "../tileOutline";

/** Tiles are laid 23.5 in apart (their tabs overlap), with straight edges at these field coordinates (from the CAD, m). */
export const TILE_PITCH = 0.5969;
export const TILE_X0 = -0.6072452;
export const TILE_Y0 = 0.0102923;
/** Farther from a seam than this (m) nothing of it shows. */
export const SEAM_REACH = 0.022;

/**
 * How far every dot of one tile is from the nearest seam (m, at most SEAM_REACH). The picture repeats: what sticks out on one side
 * comes back in on the other, because every tile has the same outline.
 */
export function seamDistances(size: number): Float32Array {
  const reach = SEAM_REACH / TILE_PITCH;
  const nearest = new Float32Array(size * size).fill(reach * reach);
  const wrap = (v: number) => ((v % size) + size) % size;
  const points = TILE_OUTLINE.length / 2;
  for (let i = 0; i < points; i++) {
    const j = (i + 1) % points;
    const [ax, ay] = [TILE_OUTLINE[i * 2], TILE_OUTLINE[i * 2 + 1]];
    const [bx, by] = [TILE_OUTLINE[j * 2], TILE_OUTLINE[j * 2 + 1]];
    const [dx, dy] = [bx - ax, by - ay];
    const length = dx * dx + dy * dy;
    if (length === 0) continue;
    const [fromX, toX] = [Math.min(ax, bx) - reach, Math.max(ax, bx) + reach].map((v) => Math.round(v * size));
    const [fromY, toY] = [Math.min(ay, by) - reach, Math.max(ay, by) + reach].map((v) => Math.round(v * size));
    for (let y = fromY; y <= toY; y++) {
      const row = wrap(y) * size;
      const py = (y + 0.5) / size - ay;
      for (let x = fromX; x <= toX; x++) {
        const px = (x + 0.5) / size - ax;
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / length));
        const [ox, oy] = [px - t * dx, py - t * dy];
        const far = ox * ox + oy * oy;
        const at = row + wrap(x);
        if (far < nearest[at]) nearest[at] = far;
      }
    }
  }
  return nearest.map((v) => Math.sqrt(v) * TILE_PITCH);
}

/**
 * The skin of the foam: pebbles with fine creases between them, `cells` across a square that repeats.
 * red, green: which way it faces. blue: how high it is.
 */
export function foamGrain(size: number, cells: number): Uint8Array {
  const wrap = (v: number, n: number) => ((v % n) + n) % n;
  const random = (x: number, y: number, k: number) => {
    const v = Math.sin((wrap(x, cells) + 1) * 127.1 + (wrap(y, cells) + 1) * 311.7 + k * 74.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [px, py] = [(x / size) * cells, (y / size) * cells];
      const [cx, cy] = [Math.floor(px), Math.floor(py)];
      let first = 9;
      let second = 9;
      let own = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const far = Math.hypot(
            cx + i + 0.15 + 0.7 * random(cx + i, cy + j, 1) - px,
            cy + j + 0.15 + 0.7 * random(cx + i, cy + j, 2) - py
          );
          if (far < first) {
            [second, first] = [first, far];
            own = random(cx + i, cy + j, 3);
          } else if (far < second) second = far;
        }
      const crease = Math.min(1, (second - first) / 0.42);
      height[y * size + x] = crease * (2 - crease) * (0.75 + 0.25 * own);
    }
  const out = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => height[wrap(y, size) * size + wrap(x, size)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [sx, sy] = [(at(x + 1, y) - at(x - 1, y)) * 2.2, (at(x, y + 1) - at(x, y - 1)) * 2.2];
      const long = Math.hypot(sx, sy, 1);
      out.set([127.5 - (127.5 * sx) / long, 127.5 - (127.5 * sy) / long, 255 * at(x, y), 255], (y * size + x) * 4);
    }
  return out;
}
