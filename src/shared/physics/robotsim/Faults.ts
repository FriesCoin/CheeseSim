// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Things that go wrong on a real robot, to see how the code and the drivers cope: a cable that comes loose, a servo that
 * burns out, a battery nobody charged. RobotSim does what they do; this lists what can break and says it in words.
 */

import { RobotSetup, deviceClass, motorSpec } from "./RobotSetup";

export type Fault = {
  /** motor = no power, encoder = its count stands still, servo = limp, sensor = no new readings, battery = nearly empty. */
  kind: "motor" | "encoder" | "servo" | "sensor" | "battery";
  /** The device's name in the configuration ("" for the battery). */
  device: string;
};

export const FAULT_GROUPS: { kind: Fault["kind"]; label: string }[] = [
  { kind: "motor", label: "A motor's power cable comes loose" },
  { kind: "encoder", label: "An encoder cable comes loose" },
  { kind: "servo", label: "A servo burns out" },
  { kind: "sensor", label: "A sensor stops answering" },
  { kind: "battery", label: "Nobody charged the battery" }
];

export function faultName({ kind, device }: Fault): string {
  switch (kind) {
    case "motor":
      return device + " has no power";
    case "encoder":
      return device + "'s encoder is unplugged";
    case "servo":
      return device + " is limp";
    case "sensor":
      return device + " stopped answering";
    case "battery":
      return "The battery is nearly empty";
  }
}

/** Everything on this robot that can break. */
export function possibleFaults(setup: RobotSetup): Fault[] {
  const devices = (wanted: string) => setup.devices.filter((d) => deviceClass(d.tag) === wanted);
  // A motor's encoder port may carry something else's encoder; either way its cable can come out
  const motors = devices("motor").filter((d) => motorSpec(d) !== null);
  return [
    ...motors.map((d): Fault => ({ kind: "motor", device: d.name })),
    ...motors.map((d): Fault => ({ kind: "encoder", device: d.name })),
    ...devices("servo").map((d): Fault => ({ kind: "servo", device: d.name })),
    ...setup.sensors
      .filter((s) => s.kind !== "camera" && setup.devices.some((d) => d.name === s.device))
      .map((s): Fault => ({ kind: "sensor", device: s.device })),
    { kind: "battery", device: "" }
  ];
}

/** Something at random, every kind as likely as the others. `roll` gives numbers from 0 to 1. */
export function surpriseFault(setup: RobotSetup, roll: () => number): Fault {
  const all = possibleFaults(setup);
  const kinds = FAULT_GROUPS.map((g) => g.kind).filter((kind) => all.some((f) => f.kind === kind));
  const kind = kinds[Math.min(kinds.length - 1, Math.floor(roll() * kinds.length))];
  const of = all.filter((f) => f.kind === kind);
  return of[Math.min(of.length - 1, Math.floor(roll() * of.length))];
}
