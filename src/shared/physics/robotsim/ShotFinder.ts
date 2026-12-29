// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Finds the shots a robot can make: for every distance to its CELL, the hood angle and the flywheel speed that go in with the
 * most room for error. It flies them in the same physics as the Drive Sim, from the numbers on the Hardware page, so a team has
 * a shot table to start from before the robot is built. Pure (npm run test:match).
 */

import { cellMouth } from "../GamePresets";
import { DEFAULT_ENVIRONMENT, FTC_FIELD, POLLEN_BALL, PhysicsEngine, Vector3 } from "../PhysicsEngine";
import { POLLEN_RADIUS } from "../PiecePhysics";
import { IN } from "../RobotConstants";
import type { MotorSpec, ServoSpec } from "./MotorCatalog";
import { Mechanism, RobotSetup, motorSpec, servoSpec } from "./RobotSetup";
import { launchAngle } from "./hoodAngles";

export type FoundShot = {
  /** From the turret's axis (or the robot's pose point) to the middle of the CELL's mouth, level (in). */
  distance: number;
  /** The hood's position (deg), and its servo's from 0 to 1 (null = no hood). */
  hood: number | null;
  servo: number | null;
  /** The flywheel motor's encoder speed (ticks/s) and its RPM. */
  ticksPerSecond: number;
  motorRpm: number;
  /** How far off the speed may be and still go in, either way (share: 0.03 = 3%). */
  room: number;
};

export type ShotTable = {
  shots: FoundShot[];
  /** The devices the numbers are for. */
  motor: string;
  servoName: string | null;
  /** The fastest the flywheel gets (ticks/s), from its motors' numbers. */
  fastest: number;
};

const DEG = Math.PI / 180;
const FLIGHT_STEP = 0.004;
/** How many exit speeds are tried for one hood angle and distance. */
const TRIES = 32;
/** Servo positions run from 600 to 2400 us unless the code changes that. */
export const servoPosition = (us: number) => (us - 600) / 1800;

const MOUTH = cellMouth("red", "audience");
const MOUTH_HEIGHT = MOUTH.center[2];
/** The mouth's tilt: it faces out and up. */
const FACE = { out: Math.hypot(MOUTH.normal[0], MOUTH.normal[1]), up: MOUTH.normal[2] };

/** What a shooter needs before anything can be worked out (null = it has it). */
export function shooterProblem(setup: RobotSetup): string | null {
  const flywheel = setup.mechanisms.find((m) => m.id === setup.balls.shooter.flywheel);
  if (!setup.balls.enabled || flywheel === undefined) return "Set up a shooter on the Hardware page first (Balls).";
  if (flywheel.drives.length === 0 || drivenBy(setup, flywheel) === null)
    return "Choose the flywheel's motor and its model on the Hardware page first.";
  return null;
}

function drivenBy(setup: RobotSetup, m: Mechanism): { name: string; ratio: number; spec: MotorSpec } | null {
  for (const drive of m.drives) {
    const device = setup.devices.find((d) => d.name === drive.device);
    const spec = device === undefined ? null : motorSpec(device);
    if (spec !== null) return { name: drive.device, ratio: drive.ratio, spec };
  }
  return null;
}

export default class ShotFinder {
  private engine = new PhysicsEngine(POLLEN_BALL, DEFAULT_ENVIRONMENT, FTC_FIELD);
  private motor: { name: string; ratio: number; spec: MotorSpec };
  private radius: number;
  private hood: Mechanism | null;

  constructor(private setup: RobotSetup) {
    const problem = shooterProblem(setup);
    if (problem !== null) throw new Error(problem);
    const flywheel = setup.mechanisms.find((m) => m.id === setup.balls.shooter.flywheel)!;
    this.motor = drivenBy(setup, flywheel)!;
    this.radius = (flywheel.diameterIn * IN) / 2;
    this.hood = setup.mechanisms.find((m) => m.id === setup.balls.shooter.hood) ?? null;
  }

  /** Height at which a ball passes the mouth, along the mouth (m from its middle; null = it doesn't get there). */
  private fly(speed: number, launchDeg: number, distance: number): number | null {
    const g = this.setup.balls.shooter;
    const up = launchDeg * DEG;
    const side = g.passes === "front" ? 1 : -1;
    const reach = this.radius + POLLEN_RADIUS;
    let state = {
      position: [
        g.axleAhead * IN + side * reach * Math.sin(up),
        0,
        g.axleHeight * IN - side * reach * Math.cos(up)
      ] as Vector3,
      velocity: [speed * Math.cos(up), 0, speed * Math.sin(up)] as Vector3,
      angularVelocity: [0, (side * speed) / POLLEN_RADIUS, 0] as Vector3,
      orientation: [1, 0, 0, 0] as [number, number, number, number],
      time: 0
    };
    // In front of the mouth is positive
    const before = ([x, , z]: Vector3) => (distance - x) * FACE.out + (z - MOUTH_HEIGHT) * FACE.up;
    let last = before(state.position);
    for (let i = 0; i < 700; i++) {
      const from = state.position;
      state = this.engine.integrateFlight(state, FLIGHT_STEP, [0, 0, 0]);
      const now = before(state.position);
      if (last > 0 && now <= 0) {
        const f = last / (last - now);
        const x = from[0] + (state.position[0] - from[0]) * f;
        const z = from[2] + (state.position[2] - from[2]) * f;
        return (x - distance) * FACE.up + (z - MOUTH_HEIGHT) * FACE.out;
      }
      last = now;
      if (state.position[2] < 0 && state.velocity[2] < 0) return null;
    }
    return null;
  }

  private goesIn(speed: number, launchDeg: number, distance: number): boolean {
    const at = this.fly(speed, launchDeg, distance);
    return at !== null && Math.abs(at) < MOUTH.halfV - POLLEN_RADIUS;
  }

  /** The widest range of exit speeds that go in from here at this angle (null = none). */
  private range(launchDeg: number, distance: number, fastest: number): { low: number; high: number } | null {
    // The least any throw needs to get that far and that high, without air
    const rise = MOUTH_HEIGHT - this.setup.balls.shooter.axleHeight * IN;
    const least = Math.sqrt(9.81 * (rise + Math.hypot(rise, distance)));
    const slowest = 0.95 * least;
    const top = Math.min(2 * least, fastest);
    if (top <= slowest) return null;
    const step = (top - slowest) / TRIES;
    let best: { low: number; high: number } | null = null;
    let from: number | null = null;
    const edge = (inside: number, outside: number) => {
      for (let i = 0; i < 6; i++) {
        const middle = (inside + outside) / 2;
        if (this.goesIn(middle, launchDeg, distance)) inside = middle;
        else outside = middle;
      }
      return inside;
    };
    for (let i = 0; i <= TRIES + 1; i++) {
      const speed = slowest + i * step;
      const inside = i <= TRIES && this.goesIn(speed, launchDeg, distance);
      if (inside && from === null) from = i === 0 ? speed : edge(speed, speed - step);
      if (!inside && from !== null) {
        const high = i > TRIES ? top : edge(speed - step, speed);
        if (best === null || high - from > best.high - best.low) best = { low: from, high };
        from = null;
      }
    }
    return best;
  }

  /** Exit speed (m/s) for one revolution per second of the flywheel. */
  private perTurn(): number {
    return Math.PI * this.radius * this.setup.balls.shooter.efficiency;
  }

  /** The hood's positions to try, and the angle the ball leaves at in each. */
  private hoods(): { hood: number; launch: number }[] {
    const h = this.hood;
    if (h === null) return [{ hood: 0, launch: this.setup.balls.shooter.fixedDeg }];
    const { min, max } = h;
    const all =
      min === null || max === null ? [h.start] : Array.from({ length: 13 }, (_, i) => min + ((max - min) * i) / 12);
    // The CELL is higher than any shooter: a shot below level can't get there
    return all.map((hood) => ({ hood, launch: launchAngle(hood) })).filter(({ launch }) => launch > 0);
  }

  /**
   * The best shot from here. `near` = the last distance's hood angle: of two about equally good ones, take the one the hood is
   * closest to, so the table doesn't jump back and forth.
   */
  find(distanceIn: number, near: number | null = null): FoundShot | null {
    const { ratio, spec } = this.motor;
    const fastest = (this.fastestTicks() / spec.ticksPerRev / ratio) * this.perTurn();
    let best: { hood: number; low: number; high: number; worth: number } | null = null;
    for (const { hood, launch } of this.hoods()) {
      const found = this.range(launch, distanceIn * IN, fastest);
      if (found === null) continue;
      const room = (found.high - found.low) / (found.high + found.low);
      const worth = room - (near === null ? 0 : 0.0006 * Math.abs(hood - near));
      if (best === null || worth > best.worth) best = { hood, ...found, worth };
    }
    if (best === null) return null;
    const middle = (best.low + best.high) / 2;
    const turns = (middle / this.perTurn()) * ratio;
    return {
      distance: distanceIn,
      hood: this.hood === null ? null : best.hood,
      servo: this.servoAt(best.hood),
      ticksPerSecond: turns * spec.ticksPerRev,
      motorRpm: turns * 60,
      room: (best.high - best.low) / (best.high + best.low)
    };
  }

  private servoDrive(): { name: string; spec: ServoSpec; atUs: number; atPos: number; perDeg: number } | null {
    for (const drive of this.hood?.drives ?? []) {
      const device = this.setup.devices.find((d) => d.name === drive.device);
      const spec = device === undefined ? null : servoSpec(device);
      if (spec === null) continue;
      const perDeg = ((drive.flip ? -1 : 1) * drive.ratio * 2000) / spec.travelDeg;
      return { name: drive.device, spec, atUs: drive.atUs, atPos: drive.atPos, perDeg };
    }
    return null;
  }

  private servoAt(hoodDeg: number): number | null {
    const s = this.servoDrive();
    return s === null ? null : servoPosition(s.atUs + (hoodDeg - s.atPos) * s.perDeg);
  }

  /** With some of the battery and the motor's torque kept to hold the speed. */
  private fastestTicks(): number {
    return (this.motor.spec.freeRpm / 60) * this.motor.spec.ticksPerRev * 0.9;
  }

  about(): Omit<ShotTable, "shots"> {
    return { motor: this.motor.name, servoName: this.servoDrive()?.name ?? null, fastest: this.fastestTicks() };
  }
}

/** The table as Java, to paste into a robot project. */
export function shotTableJava({ shots, motor, servoName }: ShotTable): string {
  const hood = shots.some((s) => s.servo !== null);
  const lines = shots.map(
    (s) =>
      "            {" +
      [s.distance.toFixed(0), s.ticksPerSecond.toFixed(0), ...(hood ? [(s.servo ?? 0).toFixed(3)] : [])].join(", ") +
      "}"
  );
  return (
    "    // Inches from the turret to the CELL's mouth, " +
    motor +
    " ticks/s" +
    (hood ? ", " + servoName + " position" : "") +
    "\n    // From CheeseScope's Find shots: check a few on the robot and correct them\n" +
    "    public static final double[][] SHOTS = {\n" +
    lines.join(",\n") +
    "\n    };\n"
  );
}
