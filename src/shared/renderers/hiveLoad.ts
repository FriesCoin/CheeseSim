// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * What each HIVE's raised CELL holds, read from the pieces the 3D field is about to draw. Because it only needs what is
 * on screen, it works the same in Drive Competition, Drive Sim and replayed logs.
 */

import { GAME_PIECES } from "../physics/RobotConstants";
import { TIP_GRAMS } from "../physics/TeleopWorld";
import type { Field3dRendererCommand, Field3dRendererCommand_AnyObj } from "./Field3dRenderer";

const IN = 0.0254;
/** The CELL trays in the HIVE's own frame (m): along the bar from the pivot, half the width across, and above the pivot. */
const CELL_NEAR = 9.0 * IN;
const CELL_MOUTH = 22.0 * IN;
const CELL_HALF_WIDTH = 10.5 * IN;
const CELL_BOTTOM = -3 * IN;
const CELL_TOP = 14 * IN;

export type HiveLoad = {
  pollen: number;
  nectar: number;
  grams: number;
  /** POLLEN still needed to tip it (0 = heavy enough). */
  toTip: number;
  /** Which end of the bar is up (+1 / -1): it changes when the HIVE tips. */
  raised: 1 | -1;
};

type Vec = [number, number, number];

/** Rotates a vector by the inverse of a [w, x, y, z] quaternion. */
function unrotate(v: Vec, q: [number, number, number, number]): Vec {
  const [w, x, y, z] = [q[0], -q[1], -q[2], -q[3]];
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

function loadOf(hive: Field3dRendererCommand_AnyObj, objects: Field3dRendererCommand_AnyObj[]): HiveLoad | null {
  const pose = hive.poses[0]?.pose;
  if (pose === undefined) return null;
  const { translation: pivot, rotation } = pose;
  // The raised CELL is on the side where the bar's own +X axis points up (or -X if it points down)
  const rise = 2 * (rotation[1] * rotation[3] - rotation[0] * rotation[2]);
  const side = rise >= 0 ? 1 : -1;
  let pollen = 0;
  let nectar = 0;
  for (const object of objects) {
    if (object.type !== "gamePiece") continue;
    const isNectar = object.variant.startsWith("Nectar");
    if (!isNectar && object.variant !== "Pollen") continue;
    for (const { pose: piece } of object.poses) {
      const [x, y, z] = unrotate(
        [piece.translation[0] - pivot[0], piece.translation[1] - pivot[1], piece.translation[2] - pivot[2]],
        rotation
      );
      const along = x * side;
      if (along < CELL_NEAR || along > CELL_MOUTH || Math.abs(y) > CELL_HALF_WIDTH) continue;
      if (z < CELL_BOTTOM || z > CELL_TOP) continue;
      if (isNectar) nectar++;
      else pollen++;
    }
  }
  const grams = pollen * GAME_PIECES.pollen.massGrams + nectar * GAME_PIECES.nectar.massGrams;
  const toTip = Math.max(0, Math.ceil((TIP_GRAMS - grams) / GAME_PIECES.pollen.massGrams - 1e-6));
  return { pollen, nectar, grams, toTip, raised: side };
}

/** Both HIVEs' loads, or null when this field has no tipping HIVEs. */
export function getHiveLoads(command: Field3dRendererCommand): { red: HiveLoad; blue: HiveLoad } | null {
  const find = (model: string) => command.objects.find((o) => o.type === "robot" && o.model === model);
  const red = find("BioBuzz HIVE Red");
  const blue = find("BioBuzz HIVE Blue");
  if (red === undefined || blue === undefined) return null;
  const loads = { red: loadOf(red, command.objects), blue: loadOf(blue, command.objects) };
  return loads.red === null || loads.blue === null ? null : { red: loads.red, blue: loads.blue };
}
