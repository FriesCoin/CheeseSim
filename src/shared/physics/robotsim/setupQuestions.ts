// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * After a team takes over its robot configuration, the rest of the setup is still another robot's. These are the
 * questions that lead from there to the team's own, each with a short answer.
 */

import {
  DevicePort,
  Mechanism,
  MechanismDrive,
  RobotSetup,
  deviceClass,
  makeSensor,
  motorSpec,
  sensorKindFor,
  servoSpec
} from "./RobotSetup";

export interface SetupQuestions {
  /** Parts of the robot that a motor or servo turned which this robot doesn't have. */
  turnedBy: { label: string; part: Mechanism; drive: MechanismDrive }[];
  /** Motors and servos whose model isn't chosen yet. The drive wheels' motors are one question. */
  models: { label: string; kind: "motor" | "servo"; devices: DevicePort[] }[];
  /** Sensors that nothing is known about but their port. */
  sensors: DevicePort[];
}

export function setupQuestions(setup: RobotSetup): SetupQuestions {
  const names = new Set(setup.devices.map((d) => d.name));
  const turnedBy = setup.mechanisms.flatMap((part) =>
    part.drives
      .filter((drive) => drive.device !== "" && !names.has(drive.device))
      .map((drive) => ({
        label: part.name + (part.drives.length > 1 ? " (" + (part.drives.indexOf(drive) + 1) + ")" : ""),
        part,
        drive
      }))
  );

  const wheels = new Set(
    setup.mechanisms.filter((m) => m.kind === "wheel").flatMap((m) => m.drives.map((d) => d.device))
  );
  const unknown = setup.devices.filter((d) => {
    const kind = deviceClass(d.tag);
    return (kind === "motor" && motorSpec(d) === null) || (kind === "servo" && servoSpec(d) === null);
  });
  const together = unknown.filter((d) => wheels.has(d.name) && deviceClass(d.tag) === "motor");
  const models: SetupQuestions["models"] = [];
  if (together.length > 0) models.push({ label: "Drive motors", kind: "motor", devices: together });
  for (const device of unknown) {
    if (together.includes(device)) continue;
    models.push({ label: device.name, kind: deviceClass(device.tag) as "motor" | "servo", devices: [device] });
  }

  const sensors = setup.devices.filter(
    (d) => sensorKindFor(d.tag) !== null && !setup.sensors.some((s) => s.device === d.name)
  );
  return { turnedBy, models, sensors };
}

/** Motors and servos that don't turn anything yet. */
export function unusedDevices(setup: RobotSetup): DevicePort[] {
  const used = new Set(setup.mechanisms.flatMap((m) => m.drives.map((d) => d.device)));
  return setup.devices.filter((d) => ["motor", "servo"].includes(deviceClass(d.tag)) && !used.has(d.name));
}

/** Takes away what this robot doesn't have: motors and servos that aren't there, and parts left with none. */
export function removeMissing(setup: RobotSetup) {
  for (const { part, drive } of setupQuestions(setup).turnedBy) {
    part.drives.splice(part.drives.indexOf(drive), 1);
    if (part.drives.length === 0) removePart(setup, part.id);
  }
}

/** Removes a part, and every mention of it. */
export function removePart(setup: RobotSetup, id: string) {
  setup.mechanisms = setup.mechanisms.filter((m) => m.id !== id);
  setup.encoders = setup.encoders.filter((e) => e.source !== "mech:" + id);
  for (const part of setup.mechanisms) {
    if (part.steeredBy === id) part.steeredBy = "";
    if (part.cad.on === id) part.cad.on = "";
  }
  for (const sensor of setup.sensors) if (sensor.mechanism === id) sensor.mechanism = "";
  const { balls } = setup;
  balls.rollers = balls.rollers.filter((r) => r.mechanism !== id);
  balls.gates = balls.gates.filter((g) => g.mechanism !== id);
  if (balls.intakeRoller === id) balls.intakeRoller = "";
  if (balls.flower.mechanism === id) balls.flower.mechanism = "";
  for (const key of ["flywheel", "turret", "hood"] as const) {
    if (balls.shooter[key] === id) balls.shooter[key] = "";
  }
  // Nothing left to pick balls up or shoot them with
  if (balls.intakeRoller === "" && balls.shooter.flywheel === "") balls.enabled = false;
}

/** Gives sensors that were only a port their usual settings. */
export function addSensors(setup: RobotSetup) {
  for (const device of setupQuestions(setup).sensors) {
    setup.sensors.push(makeSensor(sensorKindFor(device.tag)!, device.name));
  }
}
