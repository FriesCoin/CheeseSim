// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * A configuration file says which motors there are, not which one turns which wheel. Teams name them for it, though
 * ("leftFront", "fl", "back_right_drive"), so after taking over a configuration the wheels can find their own motors.
 */

import { RobotSetup, deviceClass } from "./RobotSetup";

/** Corners as two letters. R is for rear too: "rl" is rear left, "rr" rear right. */
const PAIRS: Record<string, "front left" | "front right" | "back left" | "back right"> = {
  ...{ fl: "front left", lf: "front left", fr: "front right", rf: "front right" },
  ...{ bl: "back left", lb: "back left", rl: "back left", lr: "back left" },
  ...{ br: "back right", rb: "back right", rr: "back right" }
};

/** "leftFrontDrive" -> "front left", "BR" -> "back right" (null = the name doesn't say). */
export function cornerOf(name: string): string | null {
  const words = name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/);
  const found: string[] = words.join(" ").match(/front|back|rear|left|right/g) ?? [];
  const front = found.includes("front");
  const back = found.includes("back") || found.includes("rear");
  const left = found.includes("left");
  const right = found.includes("right");
  if (front !== back && left !== right) return (front ? "front " : "back ") + (left ? "left" : "right");
  const pair = found.length === 0 ? words.find((word) => word in PAIRS) : undefined;
  return pair === undefined ? null : PAIRS[pair];
}

/**
 * Gives every drive wheel whose motor isn't in the setup the motor named after its corner.
 * @returns What was linked, in words.
 */
export function linkWheels(setup: RobotSetup): string[] {
  const motors = setup.devices.filter((d) => deviceClass(d.tag) === "motor").map((d) => d.name);
  const linked: string[] = [];
  for (const wheel of setup.mechanisms) {
    // A motor that turns more wheels than one (a tank's side) has no corner
    if (wheel.kind !== "wheel" || wheel.wheels.length !== 1) continue;
    const [{ x, y }] = wheel.wheels;
    const corner = (x > 0 ? "front " : "back ") + (y > 0 ? "left" : "right");
    for (const drive of wheel.drives) {
      if (motors.includes(drive.device)) continue;
      const fits = motors.filter((name) => cornerOf(name) === corner);
      if (fits.length !== 1) continue;
      drive.device = fits[0];
      linked.push(fits[0] + " turns the " + corner + " wheel");
    }
  }
  return linked;
}
