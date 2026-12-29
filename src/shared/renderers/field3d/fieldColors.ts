// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";

/** Paint, plastic and tape as they look on a real field. The drawn field uses them too. */
export const FIELD_COLORS = {
  red: 0xd41c22,
  blue: 0x1350c8,
  pollen: 0xffd61c,
  black: 0x1b1b1e,
  stem: 0x3d9a34
};

/** FIRST's model has the plain colors of a drawing program in it: full red, full blue. */
const INSTEAD: Record<number, number> = {
  0xff0000: FIELD_COLORS.red, // Ribs, NECTAR and tape
  0xdd5228: 0xb8181d, // Cable ties
  0x0000ff: FIELD_COLORS.blue,
  0x1651b0: 0x0f40a4,
  0xffef3f: FIELD_COLORS.pollen,
  0x303030: FIELD_COLORS.black, // Rails and printed parts
  0x641c65: 0x7a36ad, // FLOWERs: the backstop, the top layer and the pipes
  0xffba52: 0xffa62b,
  0x5fa73d: FIELD_COLORS.stem,
  0x666666: 0x4c4e55 // The drivers' trays
};

/** Gives a part of FIRST's model its real color. */
export function paintPart(mesh: THREE.Mesh) {
  for (const material of [mesh.material].flat()) {
    if (!("color" in material)) continue;
    const color = material.color as THREE.Color;
    const better = INSTEAD[color.getHex()];
    if (better !== undefined) color.setHex(better);
  }
}
