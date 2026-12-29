// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The BIOBUZZ (2026-27) field, from Competition Manual TU10 and the robot repo's own sim: where the HIVEs, FLOWERs and
 * start spots are.
 *
 * Field frame: origin at the field center, seen from the audience: +X toward the BLUE alliance wall (right), +Y away from
 * the audience, +Z up. The red wall is x = -72 in.
 */

import { FieldSolid, makeBox, makePrism } from "./FieldSolids";
import type { TargetMouth } from "./PhysicsEngine";
import { FRAME, IN, LOOSE_BALLS } from "./RobotConstants";
import type { Vector3 } from "./vector";

// ---------------------------------------------------------------------------------------------
// Drawing frame
// ---------------------------------------------------------------------------------------------

/**
 * The 3D field is drawn in FTC's traditional frame ("center-rotated", what the 2026-27 field model declares):
 * (x, y) -> (-y, x), heading + 90 deg.
 */
export function simToLogTranslation<T extends number[]>(p: T): T {
  const out = [...p] as T;
  out[0] = -p[1];
  out[1] = p[0];
  return out;
}

export function simToLogHeading(heading: number): number {
  return heading + Math.PI / 2;
}

export type Alliance = "red" | "blue";
export type HiveCell = "rear" | "audience";

/** Floor-level obstacle the robot collides with (axis-aligned box, m). */
export interface PresetObstacle {
  id: string;
  name: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Height above the tiles (m). Pieces roll over a short bar but not a FLOWER foot. Default: taller than any piece. */
  height?: number;
}

// ---------------------------------------------------------------------------------------------
// BIOBUZZ (2026-2027), Competition Manual TU10
// ---------------------------------------------------------------------------------------------

// CELL geometry: the same numbers the team's robot-code sim uses (BioBuzz-2026 repo, globals/Constants
// HIVE_* / CELL_* and sim/BioBuzzField), measured from the field CAD. A CELL is a tray on the HIVE bar,
// closed everywhere except its outer end, the mouth. In the bar's frame (x across the bar, y along it,
// z square to it, pivot at the origin) the tray runs from 9.644 in to the mouth at 21.394 in, is
// +/-10.07 in wide and spans z from -1.47 in (floor) to 12.52 in (roof ridge). The bar tips +/-30 deg
// about the pivot, 43.95 in up. Check: the up mouth then spans 53.4 - 65.5 in above the tiles (manual
// Fig 9-10: 53.5 - 65.6 in).
const HIVE_PIVOT_HEIGHT = 43.95 * IN;
const HIVE_TILT = (30 * Math.PI) / 180;
const CELL_MOUTH_DISTANCE = 21.394 * IN;
const CELL_HALF_WIDTH = 10.07 * IN;
const CELL_FLOOR_OFFSET = -1.47 * IN;
const CELL_RIDGE_HEIGHT = 12.52 * IN;
/** HIVEs are 25.5 in center to center (Fig 9-10); red on the red (left) side. */
const HIVE_X = (25.5 / 2) * IN;

/** The up CELL's mouth in the sim field frame: faces outward along the tipped bar (and 30 deg up). */
export function cellMouth(alliance: Alliance, hiveCell: HiveCell): TargetMouth {
  const pivotX = (alliance === "red" ? -1 : 1) * HIVE_X;
  const side = hiveCell === "rear" ? 1 : -1; // +y end of the bar faces the rear wall
  const angle = side * HIVE_TILT; // raises this end
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // Bar frame -> field: rotate about x by `angle`, then move to the pivot
  const toField = (y: number, z: number): [number, number] => [y * c - z * s, y * s + z * c];
  const midZ = (CELL_FLOOR_OFFSET + CELL_RIDGE_HEIGHT) / 2;
  const [cy, cz] = toField(side * CELL_MOUTH_DISTANCE, midZ);
  const [ny, nz] = toField(side, 0);
  const [vy, vz] = toField(0, 1);
  return {
    center: [pivotX, cy, HIVE_PIVOT_HEIGHT + cz],
    normal: [0, ny, nz],
    u: [1, 0, 0],
    v: [0, vy, vz],
    halfU: CELL_HALF_WIDTH,
    halfV: (CELL_RIDGE_HEIGHT - CELL_FLOOR_OFFSET) / 2
  };
}

// The HIVE as solids balls bounce off (FieldSolids.ts): the robot repo's BioBuzzField.hive() / addTray() / frame(), with its
// Constants CELL_* numbers. Each CELL is a thin tray (floor, side walls, two sloping roof panels with the slot between them,
// the closed inner end, two brace rods) open only at its mouth; a beam joins the two trays under the pivot. The frame is
// four sloped legs (from the base bars up to the apex) and a crossbar overhead. Without these a ball flew through the trays.
const CELL_NEAR = 9.644 * IN;
const CELL_RIDGE_HALF_WIDTH = 0.57 * IN;
const CELL_ROOF_SLOPE = 0.6396;
const CELL_ROD_X = 9.655 * IN;
const CELL_ROD_ACROSS = 6.22 * IN;
const CELL_ROD_RADIUS = 0.185 * IN;
const TRAY_THICKNESS = 0.25 * IN;
/**
 * The arm between the CELLs and the frame that carries both HIVEs, from FIRST's field model. The legs lean in as well as
 * toward each other: `foot` and `top` are the middles of their ends (x, y, z).
 */
const HIVE_ARM = { halfWidth: 0.55 * IN, top: -1.7 * IN, bottom: -2.7 * IN, start: 4.7 * IN };
const FRAME_LEG = {
  foot: [23.8 * IN, 18.6 * IN, 0.7 * IN] as Vector3,
  top: [12.7 * IN, 0.5 * IN, 41.4 * IN] as Vector3,
  half: 0.5 * IN
};
const FRAME_CROSSBAR_Z = 41.4 * IN;
/** The two sign panels under the crossbar: their upper and lower edges (y, z). */
const FRAME_SIGN = { halfWidth: 15.1 * IN, upper: [1.6 * IN, 40 * IN], lower: [4.25 * IN, 34.2 * IN] };

/** One HIVE bar's solids, tipped `angle` rad (+ raises the rear / +y CELL). Sim frame, metres. */
export function hiveBarSolids(alliance: Alliance, angle: number): FieldSolid[] {
  const origin: Vector3 = [(alliance === "red" ? -1 : 1) * HIVE_X, 0, HIVE_PIVOT_HEIGHT];
  const e = LOOSE_BALLS.trayRestitution;
  const w = CELL_HALF_WIDTH;
  const floor = CELL_FLOOR_OFFSET;
  const ridge = CELL_RIDGE_HEIGHT;
  const rh = CELL_RIDGE_HALF_WIDTH;
  const wallTop = ridge - CELL_ROOF_SLOPE * (w - rh);
  const t = TRAY_THICKNESS;
  const name = alliance + "-hive";
  const solids: FieldSolid[] = [
    makeBox(
      name + "-arm",
      -HIVE_ARM.halfWidth,
      HIVE_ARM.halfWidth,
      -CELL_MOUTH_DISTANCE,
      CELL_MOUTH_DISTANCE,
      HIVE_ARM.bottom,
      HIVE_ARM.top,
      angle,
      origin,
      e
    )
  ];
  for (const side of [1, -1]) {
    const cell = name + (side > 0 ? "-rear" : "-audience");
    const near = side > 0 ? CELL_NEAR : -CELL_MOUTH_DISTANCE;
    const far = side > 0 ? CELL_MOUTH_DISTANCE : -CELL_NEAR;
    const endLo = side > 0 ? near - t : far;
    const endHi = side > 0 ? near : far + t;
    solids.push(
      makeBox(cell + "-floor", -w - t, w + t, near, far, floor - t, floor, angle, origin, e),
      makeBox(cell + "-wall-left", -w - t, -w, near, far, floor, wallTop, angle, origin, e),
      makeBox(cell + "-wall-right", w, w + t, near, far, floor, wallTop, angle, origin, e),
      makePrism(
        cell + "-roof-left",
        "y",
        [
          [-w, wallTop],
          [-rh, ridge],
          [-rh, ridge + t],
          [-w, wallTop + t]
        ],
        near,
        far,
        angle,
        origin,
        e
      ),
      makePrism(
        cell + "-roof-right",
        "y",
        [
          [rh, ridge],
          [w, wallTop],
          [w, wallTop + t],
          [rh, ridge + t]
        ],
        near,
        far,
        angle,
        origin,
        e
      ),
      makePrism(
        cell + "-end",
        "y",
        [
          [-w, floor],
          [w, floor],
          [w, wallTop],
          [rh, ridge],
          [-rh, ridge],
          [-w, wallTop]
        ],
        endLo,
        endHi,
        angle,
        origin,
        e
      )
    );
    for (const x of [-CELL_ROD_X, CELL_ROD_X]) {
      solids.push(
        makeBox(
          cell + "-rod",
          x - CELL_ROD_RADIUS,
          x + CELL_ROD_RADIUS,
          near,
          far,
          CELL_ROD_ACROSS - CELL_ROD_RADIUS,
          CELL_ROD_ACROSS + CELL_ROD_RADIUS,
          angle,
          origin,
          e
        )
      );
    }
  }
  return solids;
}

/** The HIVE frame above its base bars (the bars themselves are `obstacles`): four leaning legs, the crossbar and the signs. */
export function hiveFrameSolids(): FieldSolid[] {
  const e = LOOSE_BALLS.trayRestitution;
  const origin: Vector3 = [0, 0, 0];
  const { foot, top, half: h } = FRAME_LEG;
  const solids: FieldSolid[] = [];
  // A solid can't lean two ways at once, so a leg is a stack of short pieces
  const pieces = 10;
  const at = (k: number) => foot.map((v, axis) => v + ((top[axis] - v) * k) / pieces);
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      for (let k = 0; k < pieces; k++) {
        const [low, high] = [at(k), at(k + 1)];
        const x = (side * (low[0] + high[0])) / 2;
        const outline: [number, number][] = [
          [end * low[1] - h, low[2]],
          [end * low[1] + h, low[2]],
          [end * high[1] + h, high[2]],
          [end * high[1] - h, high[2]]
        ];
        solids.push(makePrism("frame-leg", "x", outline, x - h, x + h, 0, origin, e));
      }
    }
  }
  const { halfWidth, upper, lower } = FRAME_SIGN;
  for (const end of [-1, 1]) {
    const thick = 0.25 * IN;
    const outline: [number, number][] = [
      [end * upper[0], upper[1]],
      [end * lower[0], lower[1]],
      [end * (lower[0] - thick), lower[1]],
      [end * (upper[0] - thick), upper[1]]
    ];
    solids.push(makePrism("frame-sign", "x", outline, -halfWidth, halfWidth, 0, origin, e));
  }
  const z = FRAME_CROSSBAR_Z;
  solids.push(makeBox("frame-crossbar", -top[0], top[0], -h, h, z - h, z + h, 0, origin, e));
  return solids;
}

/** Bar angle (rad, + raises the rear CELL) with this CELL facing up, fully tipped. */
export function hiveAngleFor(upCell: HiveCell): number {
  return upCell === "rear" ? HIVE_TILT : -HIVE_TILT;
}

const solidsCache = new Map<string, FieldSolid[]>();
/** The frame never moves. */
let frameSolids: FieldSolid[] | null = null;
/** The last answer: mostly nothing has moved since. */
let last = { red: NaN, blue: NaN, solids: [] as FieldSolid[] };

/** Both HIVEs and the frame at these bar angles (rad, + raises the rear CELL). Shared: don't change the result. */
export function hiveSolids(angles: { red: number; blue: number }): FieldSolid[] {
  if (angles.red === last.red && angles.blue === last.blue) return last.solids;
  const key = angles.red.toFixed(4) + "," + angles.blue.toFixed(4);
  let solids = solidsCache.get(key);
  if (solids === undefined) {
    frameSolids ??= hiveFrameSolids();
    solids = [...hiveBarSolids("red", angles.red), ...hiveBarSolids("blue", angles.blue), ...frameSolids];
    if (solidsCache.size > 200) solidsCache.clear();
    solidsCache.set(key, solids);
  }
  last = { red: angles.red, blue: angles.blue, solids };
  return solids;
}

const HALF = 72 * IN;
/** Wall to pose point for a robot backed against its wall (the back plate touching it). */
const START_BACK = (FRAME.lengthIn / 2 - FRAME.aheadIn + 0.15) * IN;

// HIVE frame base bars (FIRST's field model) and FLOWER feet (the robot repo's BioBuzzField): the solid parts a robot can't
// drive through. The frame is two floor bars joined by sloped legs and a crossbar high overhead, so a robot can drive between
// the bars (under the HIVEs) but not across them.
const FRAME_BAR_IN = 22.7 * IN;
const FRAME_BAR_OUT = 24.7 * IN;
const FRAME_FOOT_Y = 19.4 * IN;
const FLOWER_ALONG = 23.392 * IN;
const FLOWER_FOOT_ALONG = 5.951 * IN;
const FLOWER_FOOT_DEEP = 5.013 * IN;
const FLOWER_HEIGHT = 22 * IN;

function bar(id: string, minX: number, maxX: number): PresetObstacle {
  return { id, name: "HIVE frame bar", minX, maxX, minY: -FRAME_FOOT_Y, maxY: FRAME_FOOT_Y, height: 1 * IN };
}

/** The box a FLOWER's foot fills against its wall. `wallX` / `wallY` is the wall it sits on (+-1 on one axis). */
function flowerFoot(id: string, wallX: number, wallY: number, along: number): PresetObstacle {
  const half = FLOWER_FOOT_ALONG / 2;
  if (wallX !== 0) {
    const wall = wallX * HALF;
    const inner = wall - wallX * FLOWER_FOOT_DEEP;
    return {
      id,
      name: "FLOWER foot",
      minX: Math.min(wall, inner),
      maxX: Math.max(wall, inner),
      minY: along - half,
      maxY: along + half,
      height: FLOWER_HEIGHT
    };
  }
  const wall = wallY * HALF;
  const inner = wall - wallY * FLOWER_FOOT_DEEP;
  return {
    id,
    name: "FLOWER foot",
    minX: along - half,
    maxX: along + half,
    minY: Math.min(wall, inner),
    maxY: Math.max(wall, inner),
    height: FLOWER_HEIGHT
  };
}

/** The HIVE's measurements in one place, for drawing it (m; a CELL's are in the bar's own frame, from the pivot). */
export const HIVE_SHAPE = {
  pivotX: HIVE_X,
  pivotHeight: HIVE_PIVOT_HEIGHT,
  near: CELL_NEAR,
  mouth: CELL_MOUTH_DISTANCE,
  halfWidth: CELL_HALF_WIDTH,
  floor: CELL_FLOOR_OFFSET,
  ridge: CELL_RIDGE_HEIGHT,
  ridgeHalfWidth: CELL_RIDGE_HALF_WIDTH,
  /** Top of the side walls, where the roof starts. */
  wallTop: CELL_RIDGE_HEIGHT - CELL_ROOF_SLOPE * (CELL_HALF_WIDTH - CELL_RIDGE_HALF_WIDTH),
  thickness: TRAY_THICKNESS,
  rods: { x: CELL_ROD_X, z: CELL_ROD_ACROSS, radius: CELL_ROD_RADIUS },
  arm: HIVE_ARM,
  frame: {
    barIn: FRAME_BAR_IN,
    barOut: FRAME_BAR_OUT,
    barHeight: 1 * IN,
    footY: FRAME_FOOT_Y,
    leg: FRAME_LEG,
    crossbarZ: FRAME_CROSSBAR_Z,
    sign: FRAME_SIGN
  }
};

/**
 * The AprilTags: four in a row on the plate under each CELL (36h11, IDs counting up from left to right). IDs and spacing are
 * the FTC SDK's. Where the plate is comes from FIRST's field model: its middle along the bar, and its face below the pivot.
 */
export const HIVE_TAGS = {
  size: 3.25 * IN,
  offsets: [-6.5 * IN, -2.75 * IN, 2.75 * IN, 6.5 * IN],
  along: 14.02 * IN,
  face: -1.55 * IN,
  /** The white plate they are on: across and along the bar. */
  plate: [17 * IN, 5 * IN] as [number, number],
  first: { red: { rear: 30, audience: 34 }, blue: { audience: 38, rear: 42 } }
};

export const BIOBUZZ = {
  obstacles: [
    bar("frame-bar-red", -FRAME_BAR_OUT, -FRAME_BAR_IN),
    bar("frame-bar-blue", FRAME_BAR_IN, FRAME_BAR_OUT),
    // The four FLOWERs: red wall (-x), rear wall (+y), blue wall (+x), audience wall (-y)
    flowerFoot("flower-red-foot", -1, 0, -FLOWER_ALONG),
    flowerFoot("flower-rear-foot", 0, 1, -FLOWER_ALONG),
    flowerFoot("flower-blue-foot", 1, 0, FLOWER_ALONG),
    flowerFoot("flower-audience-foot", 0, -1, FLOWER_ALONG)
  ],
  /** Boxes on the tiles, by alliance. */
  zones: {
    // LOADING ZONE: ~23 in x 11 in against the alliance's wall (Fig 9-2, 9-3)
    loading: {
      red: { minX: -HALF, maxX: -HALF + 11 * IN, minY: 24 * IN, maxY: 47 * IN },
      blue: { minX: HALF - 11 * IN, maxX: HALF, minY: -47 * IN, maxY: -24 * IN }
    },
    // GARDEN: ~23 in x 2 in strip in opposite corners (red: audience-left, blue: rear-right)
    garden: {
      red: { minX: -HALF, maxX: -HALF + 23 * IN, minY: -HALF, maxY: -HALF + 2 * IN },
      blue: { minX: HALF - 23 * IN, maxX: HALF, minY: HALF - 2 * IN, maxY: HALF }
    }
  },
  // Start touching your own wall, on your side, outside the LOADING ZONE (G304)
  starts: {
    red: { x: -HALF + START_BACK, y: -12 * IN, headingDeg: 0 },
    blue: { x: HALF - START_BACK, y: 12 * IN, headingDeg: 180 }
  }
};
