// Copyright (c) 2021-2026 Littleton Robotics
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Checks whether all values in an array match the given type. */
export function checkArrayType(value: unknown, type: string): boolean {
  if (!Array.isArray(value)) return false;
  return value.every((item) => typeof item === type);
}

/** Clamps a value to a range. */
export function clampValue(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

export function getSpiralIndex(x: number, y: number): number {
  // https://stackoverflow.com/questions/9970134/get-spiral-index-from-location

  type Point = { x: number; y: number };

  const interior = (p: Point): number => {
    let a = Math.max(Math.abs(p.x), Math.abs(p.y));
    return (2 * a - 1) * (2 * a - 1);
  };

  const startPoint = (p: Point): Point => {
    let a = Math.max(Math.abs(p.x), Math.abs(p.y));
    return {
      x: a,
      y: -(a - 1)
    };
  };

  const offsetFirstRow = (pStart: Point, p: Point): number => {
    return p.y - pStart.y + 1;
  };

  let current = { x: x, y: y };
  let a = Math.max(Math.abs(current.x), Math.abs(current.y));
  let offset = 0;
  let interiorCount = interior(current);
  let start = startPoint(current);

  if (current.x === a && current.y >= start.y) {
    offset = offsetFirstRow(start, current);
    return offset + interiorCount;
  } else if (current.y === a) {
    let start2 = { x: a, y: a };
    let off1 = offsetFirstRow(start, start2);
    let off2 = start2.x - current.x;
    offset = off1 + off2;
    return offset + interiorCount;
  } else if (current.x === -a) {
    let start2 = { x: a, y: a };
    let off1 = offsetFirstRow(start, start2);
    let start3 = { x: -a, y: a };
    let off2 = start2.x - start3.x;
    let off3 = start3.y - current.y;
    offset = off1 + off2 + off3;
    return offset + interiorCount;
  } else {
    let start2 = { x: a, y: a };
    let off1 = offsetFirstRow(start, start2);
    let start3 = { x: -a, y: a };
    let off2 = start2.x - start3.x;
    let off3 = start3.y - current.y;
    let start4 = { x: -a, y: -a };
    let off4 = current.x - start4.x;
    offset = off1 + off2 + off3 + off4;
    return interiorCount + offset;
  }
}
