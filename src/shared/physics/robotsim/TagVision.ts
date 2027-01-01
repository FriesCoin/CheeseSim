// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * What a Limelight on the robot sees: the AprilTags under the HIVEs' CELLs, which move when a HIVE tips. It works out where each
 * tag is in the picture instead of drawing one, and writes the answer the way a Limelight's web server does.
 *
 * Its frames, as in Limelight's JSON examples: X right, Y down, Z ahead, for the camera and the robot; a tag's are the
 * same for someone looking straight at it. Angles are pitch, yaw, roll about X, Y, Z (deg).
 * There is no field map, so there is no botpose: the tags hang on bars that tip, which a map of fixed tags can't follow.
 *
 * Pure, so `npm run test:extras` can check it.
 */

import { FieldSolid } from "../FieldSolids";
import { Alliance, HIVE_SHAPE, HIVE_TAGS, HiveCell, hiveSolids } from "../GamePresets";
import { EMULATOR, IN } from "../RobotConstants";
import type { Vector3 } from "../vector";

const DEG = Math.PI / 180;
const { limelight: CAMERA } = EMULATOR;

/** Where something is and which way it is turned: its X (right), Y (down) and Z (ahead) directions in the frame it is given in. */
export type Placed = { at: Vector3; axes: [Vector3, Vector3, Vector3] };
export type FieldTag = Placed & { id: number };
/** A tag in the picture: where it is from the camera, and its middle in degrees from the crosshair (right and up are +). */
export type SeenTag = { id: number; inCamera: Placed; tx: number; ty: number; area: number; pts: [number, number][] };

const dot = (a: Vector3, b: Vector3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vector3, b: Vector3): Vector3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const sum = (a: Vector3, b: Vector3, scale = 1): Vector3 => [
  a[0] + b[0] * scale,
  a[1] + b[1] * scale,
  a[2] + b[2] * scale
];
/** A direction given in `frame`, in the frame that one is in. */
const outOf = (frame: Placed, v: Vector3): Vector3 =>
  sum(sum(sum([0, 0, 0], frame.axes[0], v[0]), frame.axes[1], v[1]), frame.axes[2], v[2]);

/** `thing` as seen from `from` (both given in the same frame). */
export function seenFrom(from: Placed, thing: Placed): Placed {
  const turn = (v: Vector3): Vector3 => [dot(v, from.axes[0]), dot(v, from.axes[1]), dot(v, from.axes[2])];
  return { at: turn(sub(thing.at, from.at)), axes: [turn(thing.axes[0]), turn(thing.axes[1]), turn(thing.axes[2])] };
}

/** The other way around: something given in `frame`'s own frame, in the frame `frame` is in. */
export function placedBy(frame: Placed, thing: Placed): Placed {
  const [x, y, z] = thing.axes;
  return { at: sum(frame.at, outOf(frame, thing.at)), axes: [outOf(frame, x), outOf(frame, y), outOf(frame, z)] };
}

/** A camera (or the robot, with no tilt) at a spot, looking `yaw` from +X and `pitch` up (rad). X ahead, Y left, Z up. */
export function looking(at: Vector3, yaw: number, pitch = 0): Placed {
  const [c, s, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  return {
    at,
    axes: [
      [s, -c, 0],
      [c * sp, s * sp, -cp],
      [c * cp, s * cp, sp]
    ]
  };
}

/** x, y, z (m), pitch, yaw, roll (deg), as Limelight writes a pose. */
export function poseNumbers({ at, axes: [x, y, z] }: Placed): number[] {
  const yaw = Math.asin(Math.max(-1, Math.min(1, -x[2])));
  return [...at, Math.atan2(y[2], z[2]) / DEG, yaw / DEG, Math.atan2(x[1], x[0]) / DEG];
}

/** Every AprilTag on the field, with the HIVE bars tipped like this (rad, + raises the rear CELL). Field frame, m. */
export function fieldTags(angles: Record<Alliance, number>): FieldTag[] {
  const tags: FieldTag[] = [];
  const { pivotX, pivotHeight } = HIVE_SHAPE;
  for (const alliance of ["red", "blue"] as const) {
    const [c, s] = [Math.cos(angles[alliance]), Math.sin(angles[alliance])];
    const turn = ([x, y, z]: Vector3): Vector3 => [x, y * c - z * s, y * s + z * c];
    const pivot: Vector3 = [alliance === "red" ? -pivotX : pivotX, 0, pivotHeight];
    for (const cell of ["rear", "audience"] as HiveCell[]) {
      // The plate faces the tiles, its top toward the CELL's mouth: upright for someone in front of that CELL
      const side = cell === "rear" ? 1 : -1;
      const middle: Vector3 = [0, side * HIVE_TAGS.along, HIVE_TAGS.face];
      const right: Vector3 = [-side, 0, 0];
      const axes: FieldTag["axes"] = [turn(right), turn([0, -side, 0]), turn([0, 0, 1])];
      HIVE_TAGS.offsets.forEach((offset, i) =>
        tags.push({ id: HIVE_TAGS.first[alliance][cell] + i, at: sum(pivot, turn(sum(middle, right, offset))), axes })
      );
    }
  }
  return tags;
}

/** Does the straight line between two points go through a solid? */
export function blocks(solid: FieldSolid, from: Vector3, to: Vector3): boolean {
  for (let k = 0; k < 3; k++) {
    if (Math.max(from[k], to[k]) < solid.min[k] || Math.min(from[k], to[k]) > solid.max[k]) return false;
  }
  // In the solid's own frame: along its axis, and in the plane of its outline
  const [c, s] = [Math.cos(solid.angle), Math.sin(solid.angle)];
  const own = (p: Vector3): Vector3 => {
    const [x, y, z] = sub(p, solid.origin);
    const [by, bz] = [y * c + z * s, -y * s + z * c];
    return solid.axis === "y" ? [x, bz, by] : [by, bz, x];
  };
  const a = own(from);
  const d = sub(own(to), a);
  let [enter, leave] = [0, 1];
  /** Keeps the part of the line where a value going from `start`, changing by `change`, is at most `most`. */
  const keep = (start: number, change: number, most: number) => {
    if (Math.abs(change) < 1e-12) {
      if (start > most) leave = -1;
    } else if (change > 0) leave = Math.min(leave, (most - start) / change);
    else enter = Math.max(enter, (most - start) / change);
  };
  keep(a[2], d[2], solid.e1);
  keep(-a[2], -d[2], -solid.e0);
  solid.edgeNormals.forEach(([na, nb], i) => keep(na * a[0] + nb * a[1], na * d[0] + nb * d[1], solid.edgeOffsets[i]));
  return enter < leave;
}

/** The tags a camera sees, biggest first. */
export function seenTags(camera: Placed, angles: Record<Alliance, number>): SeenTag[] {
  const wide = Math.tan((CAMERA.fovDeg[0] * DEG) / 2);
  const high = Math.tan((CAMERA.fovDeg[1] * DEG) / 2);
  const half = HIVE_TAGS.size / 2;
  const solids = hiveSolids(angles);
  const seen: SeenTag[] = [];
  for (const tag of fieldTags(angles)) {
    const toCamera = sub(camera.at, tag.at);
    const facing = -dot(toCamera, tag.axes[2]) / Math.hypot(...toCamera);
    if (facing < Math.cos(CAMERA.steepestDeg * DEG)) continue;
    const inCamera = seenFrom(camera, tag);
    // All four corners have to be in the picture
    const corners = [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half]
    ].map(([x, y]): [number, number] | null => {
      const [cx, cy, cz] = sum(sum(inCamera.at, inCamera.axes[0], x), inCamera.axes[1], y);
      if (cz < 0.05) return null;
      const at: [number, number] = [cx / cz / wide, cy / cz / high];
      return Math.abs(at[0]) > 1 || Math.abs(at[1]) > 1 ? null : at;
    });
    if (!corners.every((p) => p !== null)) continue;
    // Its share of the picture, which is 2 x 2 in these units
    const doubled = corners.reduce((total, [x, y], i) => {
      const [nx, ny] = corners[(i + 1) % 4];
      return total + x * ny - nx * y;
    }, 0);
    const area = Math.abs(doubled) / 2 / 4;
    if (Math.sqrt(area * CAMERA.pixels[0] * CAMERA.pixels[1]) < CAMERA.leastTagPixels) continue;
    const pts = corners.map(([x, y]): [number, number] => [
      tidy(((x + 1) / 2) * CAMERA.pixels[0]),
      tidy(((y + 1) / 2) * CAMERA.pixels[1])
    ]);
    // From just in front of the plate it is stuck to
    const surface = sum(tag.at, tag.axes[2], -0.25 * IN);
    if (solids.some((solid) => blocks(solid, surface, camera.at))) continue;
    const [x, y, z] = inCamera.at;
    seen.push({ id: tag.id, inCamera, tx: Math.atan2(x, z) / DEG, ty: Math.atan2(-y, z) / DEG, area, pts });
  }
  return seen.sort((a, b) => b.area - a.area);
}

const tidy = (v: number) => Math.round(v * 1e6) / 1e6;

/**
 * A Limelight's answer to /results (docs.limelightvision.io, "JSON results specification").
 * @param mount The camera in the robot's frame, as its settings page has it.
 * @param ms When the picture was taken, on the camera's clock.
 */
export function limelightResults(seen: SeenTag[], mount: Placed, ms: number, pipeline: number): object {
  const none = [0, 0, 0, 0, 0, 0];
  const pose = (placed: Placed) => poseNumbers(placed).map(tidy);
  const [wide, high] = CAMERA.pixels;
  const best = seen[0];
  const origin: Placed = {
    at: [0, 0, 0],
    axes: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1]
    ]
  };
  const Fiducial = seen.map(({ id, inCamera, tx, ty, area, pts }) => {
    const inRobot = placedBy(mount, inCamera);
    return {
      fID: id,
      fam: "36H11C",
      pts,
      skew: [],
      t6c_ts: pose(seenFrom(inCamera, origin)),
      t6r_fs: none,
      t6r_ts: pose(seenFrom(inRobot, origin)),
      t6t_cs: pose(inCamera),
      t6t_rs: pose(inRobot),
      ta: tidy(area),
      tx: tidy(tx),
      ty: tidy(ty),
      tx_nocross: tidy(tx),
      ty_nocross: tidy(ty),
      txp: tidy((wide / 2) * (1 + Math.tan(tx * DEG) / Math.tan((CAMERA.fovDeg[0] * DEG) / 2))),
      typ: tidy((high / 2) * (1 - Math.tan(ty * DEG) / Math.tan((CAMERA.fovDeg[1] * DEG) / 2)))
    };
  });
  return {
    v: best === undefined ? 0 : 1,
    pID: pipeline,
    pTYPE: "pipe_fiducial",
    ts: tidy(ms),
    tl: tidy(CAMERA.latencyMs - CAMERA.captureMs),
    cl: CAMERA.captureMs,
    tx: tidy(best?.tx ?? 0),
    ty: tidy(best?.ty ?? 0),
    txnc: tidy(best?.tx ?? 0),
    tync: tidy(best?.ty ?? 0),
    // Percent here, a share of 1 for each tag: that is how a Limelight has it
    ta: tidy((best?.area ?? 0) * 100),
    botpose: none,
    botpose_wpiblue: none,
    botpose_wpired: none,
    botpose_orb: none,
    botpose_orb_wpiblue: none,
    botpose_orb_wpired: none,
    botpose_tagcount: 0,
    botpose_span: 0,
    botpose_avgdist: 0,
    botpose_avgarea: 0,
    stdev_mt1: none,
    stdev_mt2: none,
    t6c_rs: none,
    PythonOut: [0, 0, 0, 0, 0, 0, 0, 0],
    Retro: [],
    Fiducial,
    Detector: [],
    Classifier: [],
    Barcode: []
  };
}
