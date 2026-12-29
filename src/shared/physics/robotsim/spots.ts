// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Places on the field marked while driving, written as poses for an autonomous. */

import type { Alliance } from "../GamePresets";
import { IN } from "../RobotConstants";

/** Where a robot stands: the field frame, in m and degrees. */
export type Spot = {
  name: string;
  x: number;
  y: number;
  headingDeg: number;
  /** Your alliance when it was marked. The field looks the same from the other side, turned by half. */
  alliance: Alliance;
};

/**
 * pedro = inches from the corner on the audience's left, x along the audience's wall, y away from the audience.
 * ftc = inches from the middle, x toward the audience, y toward the blue wall (FTC's own coordinates, also Road Runner's).
 */
export type SpotFrame = "pedro" | "ftc";

const HALF_IN = 72;
const wrap = (deg: number) => (((deg % 360) + 540) % 360) - 180;

/** The same place for the other alliance. */
export function turned(spot: Spot): Spot {
  return {
    ...spot,
    x: -spot.x,
    y: -spot.y,
    headingDeg: wrap(spot.headingDeg + 180),
    alliance: spot.alliance === "red" ? "blue" : "red"
  };
}

/** x and y (in) and heading (deg, 0 to 360) as the library counts them. */
export function spotIn(frame: SpotFrame, { x, y, headingDeg }: Pick<Spot, "x" | "y" | "headingDeg">): number[] {
  const [a, b, h] =
    frame === "pedro" ? [x / IN + HALF_IN, y / IN + HALF_IN, headingDeg] : [-y / IN, x / IN, headingDeg + 90];
  // Rounded first: 359.96 is 0, not 360. And no "-0"
  const heading = Math.round((((h % 360) + 360) % 360) * 10) / 10;
  return [Math.round(a * 10) / 10 + 0, Math.round(b * 10) / 10 + 0, heading === 360 ? 0 : heading];
}

/** "Pick up 2" -> PICK_UP_2, and never the same name twice. */
function constants(spots: Spot[]): string[] {
  const used = new Set<string>();
  return spots.map(({ name }, i) => {
    let base = name
      .normalize("NFKD")
      .replace(/[^A-Za-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .toUpperCase();
    if (base === "") base = "SPOT_" + (i + 1);
    if (/^\d/.test(base)) base = "SPOT_" + base;
    let unique = base;
    for (let k = 2; used.has(unique); k++) unique = base + "_" + k;
    used.add(unique);
    return unique;
  });
}

/** Java constants for one alliance, to paste into an autonomous. */
export function spotsJava(spots: Spot[], frame: SpotFrame, alliance: Alliance): string {
  const names = constants(spots);
  const type = frame === "pedro" ? "Pose" : "Pose2d";
  const where =
    frame === "pedro"
      ? "Pedro Pathing: inches from the corner on the audience's left"
      : "FTC and Road Runner: inches from the middle of the field";
  return [
    "// Marked in CheeseScope, " + alliance + " alliance. " + where,
    ...spots.map((spot, i) => {
      const [x, y, heading] = spotIn(frame, spot.alliance === alliance ? spot : turned(spot));
      return (
        `public static final ${type} ${names[i]} = ` +
        `new ${type}(${x.toFixed(1)}, ${y.toFixed(1)}, Math.toRadians(${heading}));`
      );
    }),
    ""
  ].join("\n");
}
