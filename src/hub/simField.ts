// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Turns what the simulated robot reports into what the 3D field draws. */

import { Config3dRobot, DRAWN_FIELD } from "../shared/CheeseScopeAssets";
import type { Pose3d } from "../shared/geometry";
import type { LiveScore } from "../shared/physics/FieldScore";
import { simToLogHeading, simToLogTranslation } from "../shared/physics/GamePresets";
import { TEAM_CAD, restingParts } from "../shared/physics/RobotModelParts";
import type { RobotSetup } from "../shared/physics/robotsim/RobotSetup";
import type { RobotSimView } from "../shared/physics/robotsim/RobotSim";
import type { Spot } from "../shared/physics/robotsim/spots";
import type { Field3dCommand, Field3dObject } from "../shared/renderers/Field3dRenderer";

const IN = 0.0254;
/** The game's field without its fixed HIVE bars and staged balls: the sim draws those itself, so they can move. */
const TIPPING_FIELD = "FTC:BioBuzz Sim Field";
const HIVE_MODELS = ["BioBuzz HIVE Red", "BioBuzz HIVE Blue"];
const LAST_SHOT_COLOR = "#ffd75e";
const SPOT_COLOR = "#b592f7";
/** A marked spot: a ring this big on the tiles, with a line to where the robot faces (m). */
const SPOT_RADIUS = 0.09;
const SPOT_LINE = 0.24;

/** The robots to choose from (the HIVE bars are models too). */
export function robotChoices(): Config3dRobot[] {
  return (window.assets?.robots ?? []).filter((robot) => !HIVE_MODELS.includes(robot.name));
}

/** The robot that will be drawn: the one picked if installed, else the team's, else any. */
export function robotModel(wanted: string): Config3dRobot | undefined {
  const robots = robotChoices();
  return robots.find((r) => r.name === wanted) ?? robots.find((r) => r.name === TEAM_CAD) ?? robots[0];
}

function chooseField(): string {
  const fields = window.assets?.field3ds ?? [];
  if (fields.some((field) => field.id === TIPPING_FIELD)) return TIPPING_FIELD;
  // The newest season's ("20262027FTCField")
  const year = (id: string) => Number(/20\d{2}/.exec(id)?.[0] ?? 0);
  return [...fields].sort((a, b) => year(b.id) - year(a.id))[0]?.id ?? DRAWN_FIELD.id;
}

/** What to tell the driver when the tipping field isn't on this computer (null = it is). */
export function fieldNotice(): string | null {
  if (window.assets === null || [TIPPING_FIELD, DRAWN_FIELD.id].includes(chooseField())) return null;
  return "The tipping field isn't installed, so the HIVEs don't tip on screen. The sim still weighs them.";
}

/** Where each of the CAD's moving parts is, in the robot's frame. */
function partPoses(view: RobotSimView, robot: Config3dRobot, setup: RobotSetup): Pose3d[] {
  return robot.components.map((component, i) => {
    const part = view.parts.find((p) => p.part === i);
    const mechanism = setup.mechanisms.find((m) => m.cad.part === i);
    if (part === undefined || mechanism === undefined) {
      // Nothing turns it: where the CAD has it
      if (robot.name === TEAM_CAD && restingParts[i] !== undefined) return restingParts[i];
      const at = component.zeroedPosition.map((z, k) => robot.position[k] - z) as Pose3d["translation"];
      return { translation: robot.split !== undefined ? [0, 0, 0] : at, rotation: [1, 0, 0, 0] };
    }
    const [x, y, z] = part.translation;
    if (robot.split === undefined) return { translation: [x, y, z], rotation: part.quaternion };
    // Split parts keep the CAD's own origin, so turn them about their pivot
    const [qw, qx, qy, qz] = part.quaternion;
    const [a, b, c] = mechanism.cad.pivot.map((p) => p * IN);
    const tx = 2 * (qy * c - qz * b);
    const ty = 2 * (qz * a - qx * c);
    const tz = 2 * (qx * b - qy * a);
    return {
      translation: [
        x - (a + qw * tx + qy * tz - qz * ty),
        y - (b + qw * ty + qz * tx - qx * tz),
        z - (c + qw * tz + qx * ty - qy * tx)
      ],
      rotation: part.quaternion
    };
  });
}

/** The ring starts and ends in front, where the line goes out. */
function spotMark({ x, y, headingDeg }: Spot): Pose3d[] {
  const [cx, cy] = simToLogTranslation<[number, number]>([x, y]);
  const heading = simToLogHeading((headingDeg * Math.PI) / 180);
  const point = (radius: number, turn: number): Pose3d => ({
    translation: [cx + radius * Math.cos(heading + turn), cy + radius * Math.sin(heading + turn), 0.012],
    rotation: [1, 0, 0, 0]
  });
  return [point(SPOT_LINE, 0), ...Array.from({ length: 25 }, (_, i) => point(SPOT_RADIUS, (i / 24) * 2 * Math.PI))];
}

export function drawField(
  view: RobotSimView | null,
  robot: Config3dRobot | undefined,
  setup: RobotSetup,
  score: LiveScore | null,
  /** Where the ghost of your best match is. */
  ghost: [number, number, number] | null = null,
  spots: Spot[] = []
): Field3dCommand {
  const field = chooseField();
  const objects: Field3dObject[] = [];
  if (ghost !== null) {
    const { lengthIn, widthIn, aheadIn } = setup.body;
    objects.push({
      type: "ghost",
      pose: {
        translation: [ghost[0], ghost[1], 0.01],
        rotation: [Math.cos(ghost[2] / 2), 0, 0, Math.sin(ghost[2] / 2)]
      },
      frame: { length: lengthIn * IN, width: widthIn * IN, ahead: aheadIn * IN }
    });
  }
  if (view !== null) {
    const [x, y, heading] = view.pose;
    objects.push({
      type: "robot",
      model: robot?.name ?? "",
      pose: { translation: [x, y, 0], rotation: [Math.cos(heading / 2), 0, 0, Math.sin(heading / 2)] },
      components: robot === undefined ? [] : partPoses(view, robot, setup)
    });
    const still = (list: [number, number, number][]): Pose3d[] =>
      list.map((translation) => ({ translation, rotation: [1, 0, 0, 0] }));
    const pieces = (variant: string, list: [number, number, number][]) =>
      objects.push({ type: "gamePiece", variant, poses: still(list), time: view.t });
    pieces("Pollen", view.pollen);
    pieces("Pollen", view.held);
    pieces("Nectar (Red)", view.nectarRed);
    pieces("Nectar (Blue)", view.nectarBlue);
    if (field === DRAWN_FIELD.id) {
      view.hives.forEach(({ translation, quaternion }, i) =>
        objects.push({ type: "hive", alliance: i === 0 ? "red" : "blue", pose: { translation, rotation: quaternion } })
      );
    } else if (field === TIPPING_FIELD) {
      view.hives.forEach(({ translation, quaternion }, i) =>
        objects.push({
          type: "robot",
          model: HIVE_MODELS[i],
          pose: { translation, rotation: quaternion },
          components: []
        })
      );
    }
    for (const { name, alliance, pose, holding, nectar } of view.others)
      objects.push({
        type: "bot",
        name,
        alliance,
        holding,
        nectar,
        pose: {
          translation: [pose[0], pose[1], 0],
          rotation: [Math.cos(pose[2] / 2), 0, 0, Math.sin(pose[2] / 2)]
        }
      });
    objects.push({ type: "trajectory", color: LAST_SHOT_COLOR, poses: still(view.lastShot) });
  }
  for (const spot of spots) objects.push({ type: "trajectory", color: SPOT_COLOR, poses: spotMark(spot) });
  return { field, objects, score };
}
