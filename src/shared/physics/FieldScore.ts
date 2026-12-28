// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * What a BIOBUZZ field is worth, and what the scoreboard shows (MatchHud.ts).
 *
 * Points are either MADE (nothing can take them away: TIPs, fouls, and everything else once it has been judged) or PENDING
 * (they only count when the period or the match ends: balls in a raised CELL and in a GARDEN, LEAVE, PARK).
 *
 * It only needs positions in the drawing frame. Pure (no DOM), so `npm run test:sim` can check it.
 */

import { Alliance, BIOBUZZ } from "./GamePresets";
import { FTC_FIELD } from "./PhysicsEngine";
import { NECTAR_RADIUS, POLLEN_RADIUS } from "./PiecePhysics";
import { GAME_PIECES, IN } from "./RobotConstants";
import { TIP_GRAMS, TeleopWorld } from "./TeleopWorld";
import type { Vector3 } from "./vector";

/** Match points from the Competition Manual (TU15), Table 10-2. FLOWERs are left out: no sim puts NECTAR in one. */
export const POINTS = { leave: 3, park: 5, tip: 20, cell: 2, garden: 1 };
export const AUTO_SECONDS = 30;
export const TELEOP_SECONDS = 120;
/** PARK is shown as pending in the last this-many seconds of TELEOP. */
export const ENDGAME_SECONDS = 20;

// -------------------------------------------------------------------------------------------- What the scoreboard shows

/** Points by what they were scored with: the rows of the scoreboard's breakdown. */
export type Points = { leavePark: number; hive: number; flower: number; garden: number; foul: number };
export const NO_POINTS: Readonly<Points> = { leavePark: 0, hive: 0, flower: 0, garden: 0, foul: 0 };

export function totalPoints(points: Points): number {
  return points.leavePark + points.hive + points.flower + points.garden + points.foul;
}

/** One alliance's end of the scoreboard. */
export type ScoreSide = {
  made: Points;
  pending: Points;
  /** HIVE TIPs in this match. Each one lets the drive team bring in 1 NECTAR. */
  tips: number;
  /** POLLEN that would still tip its HIVE (0 = heavy enough). */
  toTip: number;
  /** Its robots, for the breakdown. */
  names: string[];
};

export type LiveScore = {
  /** Your alliance: its end of the bar says YOU. */
  me: Alliance;
  period: "PRE-MATCH" | "AUTONOMOUS" | "TRANSITION" | "TELEOP" | "FINAL";
  /** Seconds left in the period. */
  clock: number;
  red: ScoreSide;
  blue: ScoreSide;
};

// -------------------------------------------------------------------------------------------- Balls on the field

/** The CELL trays in the HIVE's own frame (m), with a little margin: along the bar from the pivot, half across, and up. */
const CELL_NEAR = 9 * IN;
const CELL_MOUTH = 22 * IN;
const CELL_HALF_WIDTH = 10.5 * IN;
const CELL_BOTTOM = -3 * IN;
const CELL_TOP = 14 * IN;
/** A HIVE rests tipped 30 deg to one side; flatter than this it is on its way over. */
const RESTING_TILT = Math.sin((29 * Math.PI) / 180);
/** A ball this far off the tiles (m) is still on them. */
const FLOOR_SLACK = 0.02;

export type HivePose = { translation: Vector3; quaternion: [w: number, x: number, y: number, z: number] };

export type AllianceBalls = {
  /** Balls in its HIVE's raised CELL. */
  cell: number;
  /** Balls on the tiles at least partly in its GARDEN, whatever their color. */
  garden: number;
  /** POLLEN that would still tip its HIVE. */
  toTip: number;
  /** Its HIVE is swinging from one side to the other. */
  swinging: boolean;
};

/** Rotates a vector by the inverse of a [w, x, y, z] quaternion. */
function unrotate(v: Vector3, q: HivePose["quaternion"]): Vector3 {
  const [w, x, y, z] = [q[0], -q[1], -q[2], -q[3]];
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

/** Counts the balls that matter to each alliance. Positions and HIVE poses are in the drawing frame (m). */
export function countBalls(
  hives: Record<Alliance, HivePose>,
  pollen: Vector3[],
  nectar: Vector3[]
): Record<Alliance, AllianceBalls> {
  const count = (alliance: Alliance): AllianceBalls => {
    const { translation: pivot, quaternion: q } = hives[alliance];
    // Sine of the bar's tilt: positive when its own +X end is the raised one
    const rise = 2 * (q[1] * q[3] - q[0] * q[2]);
    const inCell = (ball: Vector3) => {
      const [x, y, z] = unrotate([ball[0] - pivot[0], ball[1] - pivot[1], ball[2] - pivot[2]], q);
      const along = rise >= 0 ? x : -x;
      return (
        along > CELL_NEAR && along < CELL_MOUTH && Math.abs(y) < CELL_HALF_WIDTH && z > CELL_BOTTOM && z < CELL_TOP
      );
    };
    const garden = BIOBUZZ.zones.garden[alliance];
    const inGarden = (radius: number) => (ball: Vector3) => {
      // Drawing frame -> field frame, which the zones are in (see simToLogTranslation)
      const [x, y] = [ball[1], -ball[0]];
      return (
        ball[2] < radius + FLOOR_SLACK &&
        x > garden.minX - radius &&
        x < garden.maxX + radius &&
        y > garden.minY - radius &&
        y < garden.maxY + radius
      );
    };
    const cellPollen = pollen.filter(inCell).length;
    const cellNectar = nectar.filter(inCell).length;
    const grams = cellPollen * GAME_PIECES.pollen.massGrams + cellNectar * GAME_PIECES.nectar.massGrams;
    return {
      cell: cellPollen + cellNectar,
      garden: pollen.filter(inGarden(POLLEN_RADIUS)).length + nectar.filter(inGarden(NECTAR_RADIUS)).length,
      toTip: Math.max(0, Math.ceil((TIP_GRAMS - grams) / GAME_PIECES.pollen.massGrams - 1e-6)),
      swinging: Math.abs(rise) < RESTING_TILT
    };
  };
  return { red: count("red"), blue: count("blue") };
}

/** The same for a simulated field (the tests). */
export function worldBalls(world: TeleopWorld): Record<Alliance, AllianceBalls> {
  return countBalls({ red: world.hivePose("red"), blue: world.hivePose("blue") }, world.pollenLog(), [
    ...world.nectarLog("red"),
    ...world.nectarLog("blue")
  ]);
}

/** What those balls would be worth if the match ended now. */
export function ballPoints(balls: AllianceBalls | undefined): Points {
  if (balls === undefined) return { ...NO_POINTS };
  return { ...NO_POINTS, hive: balls.cell * POINTS.cell, garden: balls.garden * POINTS.garden };
}

// -------------------------------------------------------------------------------------------- Robots

type Stance = { x: number; y: number; heading: number };
/** The robot's outside size, and how far its middle is ahead of the pose point (m). */
export type Frame = { length: number; width: number; ahead: number };
/** Closer to the wall than this counts as touching it. */
const WALL_TOUCH = 1.5 * IN;

/** The four corners of the robot's frame (field frame, m). */
function robotCorners(robot: Stance, frame: Frame): [number, number][] {
  const c = Math.cos(robot.heading);
  const s = Math.sin(robot.heading);
  return [-1, 1].flatMap((end) =>
    [-1, 1].map((side): [number, number] => {
      const x = frame.ahead + (end * frame.length) / 2;
      const y = (side * frame.width) / 2;
      return [robot.x + x * c - y * s, robot.y + x * s + y * c];
    })
  );
}

/** The robot touches the perimeter wall, so it has not LEFT. Field frame. */
export function touchingWall(robot: Stance, frame: Frame): boolean {
  const limit = FTC_FIELD.halfX - WALL_TOUCH;
  return robotCorners(robot, frame).some((p) => Math.abs(p[0]) >= limit || Math.abs(p[1]) >= limit);
}

/** The robot is at least partly in its alliance's LOADING ZONE: PARKED. Field frame. */
export function inLoadingZone(robot: Stance, frame: Frame, alliance: Alliance): boolean {
  const zone = BIOBUZZ.zones.loading[alliance];
  const corners = robotCorners(robot, frame);
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  return (
    Math.max(...xs) >= zone.minX &&
    Math.min(...xs) <= zone.maxX &&
    Math.max(...ys) >= zone.minY &&
    Math.min(...ys) <= zone.maxY
  );
}
