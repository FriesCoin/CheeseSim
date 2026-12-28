// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The team robot model ("BioBuzz CAD") and where its moving parts rest: turret, hood, intake, pollinator, as the robot
 * repo's sim places them (BioBuzzSimConfig.MODEL_*; the model's own pivots must match).
 */

import type { Pose3d } from "../geometry";
import { IN } from "./RobotConstants";

export const TEAM_CAD = "BioBuzz CAD";
export const TEAM_PARTS = ["Turret", "Hood", "Intake", "Pollinator"];

/** Pitched about the robot's left-right axis (radians, positive lowers the front). */
const part = (x: number, z: number, pitch: number): Pose3d => ({
  translation: [x * IN, 0, z * IN],
  rotation: [Math.cos(pitch / 2), 0, Math.sin(pitch / 2), 0]
});

const TURRET_X = -2.119;
export const restingParts: Pose3d[] = [
  part(TURRET_X, 10.2, 0),
  part(TURRET_X + 2.056, 12.599, Math.PI / 180),
  part(6.299, 4.292, 0.248),
  part(4.437, 5.103, 0)
];
