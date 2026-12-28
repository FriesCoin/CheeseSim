// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Where the simulated robot stands, in the sim frame the field's zones and walls are in (see simToLogTranslation). */

import type { Alliance } from "../GamePresets";
import { IN } from "../RobotConstants";
import type { RobotSetup } from "./RobotSetup";
import type { RobotSimView } from "./RobotSim";

export type FieldNow = {
  me: Alliance;
  /** The pose point (m, rad). */
  robot: { x: number; y: number; heading: number };
  /** The frame around it (m). */
  frame: { length: number; width: number; ahead: number };
};

export function fieldNow(v: Pick<RobotSimView, "pose">, setup: RobotSetup, me: Alliance): FieldNow {
  const { lengthIn, widthIn, aheadIn } = setup.body;
  return {
    me,
    robot: { x: v.pose[1], y: -v.pose[0], heading: v.pose[2] - Math.PI / 2 },
    frame: { length: lengthIn * IN, width: widthIn * IN, ahead: aheadIn * IN }
  };
}

/** The frame's four corners on the field (m). */
export function robotCornersAt(robot: FieldNow["robot"], frame: FieldNow["frame"]): [number, number][] {
  const c = Math.cos(robot.heading);
  const s = Math.sin(robot.heading);
  return [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1]
  ].map(([a, b]) => {
    const x = frame.ahead + (a * frame.length) / 2;
    const y = (b * frame.width) / 2;
    return [robot.x + x * c - y * s, robot.y + x * s + y * c];
  });
}
