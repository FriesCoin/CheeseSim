// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Turns what the simulated robot reports into what the 3D field draws. */

import { Config3dRobot, DRAWN_FIELD } from "../shared/CheeseSimAssets";
import type { Pose3d } from "../shared/geometry";
import type { LiveScore } from "../shared/physics/FieldScore";
import { simToLogHeading, simToLogTranslation } from "../shared/physics/GamePresets";
import { TEAM_CAD } from "../shared/physics/RobotModelParts";
import type { RobotSetup } from "../shared/physics/robotsim/RobotSetup";
import type { RobotSimView } from "../shared/physics/robotsim/RobotSim";
import type { Spot } from "../shared/physics/robotsim/spots";
import type { Vector3 } from "../shared/physics/vector";
import type { Field3dCommand, Field3dObject, Field3dStage } from "../shared/renderers/Field3dRenderer";

const IN = 0.0254;
/** An older model of the game's field, without HIVEs: those came as robots beside it. */
const TIPPING_FIELD = "FTC:BioBuzz Sim Field";
const HIVE_MODELS = ["BioBuzz HIVE Red", "BioBuzz HIVE Blue"];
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
  // The newest season's own model ("2026-2027 Field"): its HIVEs are taken out and tipped
  const year = (id: string) => Number(/20\d{2}/.exec(id)?.[0] ?? 0);
  const official = [...fields].filter((f) => f.id !== TIPPING_FIELD).sort((a, b) => year(b.id) - year(a.id))[0];
  return official?.id ?? fields[0]?.id ?? DRAWN_FIELD.id;
}

/** Where each of the CAD's moving parts is, in the robot's frame. */
function partPoses(view: RobotSimView, robot: Config3dRobot, setup: RobotSetup): Pose3d[] {
  const poses: Pose3d[] = [];
  /** Where the CAD has a part's origin. */
  const atRest = (i: number) => robot.components[i].zeroedPosition.map((z, k) => robot.position[k] - z) as Vector3;
  robot.components.forEach((component, i) => {
    const part = view.parts.find((p) => p.part === i);
    const mechanism = setup.mechanisms.find((m) => m.cad.part === i);
    if (part === undefined || mechanism === undefined) {
      // Nothing turns it: where the CAD has it, on what carries it
      const carrier = component.on === undefined ? undefined : poses[component.on];
      if (robot.split !== undefined) poses.push({ translation: [0, 0, 0], rotation: [1, 0, 0, 0] });
      else if (carrier === undefined) poses.push({ translation: atRest(i), rotation: [1, 0, 0, 0] });
      else {
        const base = atRest(component.on!);
        const [x, y, z] = turn(carrier.rotation, atRest(i).map((v, k) => v - base[k]) as Vector3);
        const [cx, cy, cz] = carrier.translation;
        poses.push({ translation: [cx + x, cy + y, cz + z], rotation: carrier.rotation });
      }
      return;
    }
    const [x, y, z] = part.translation;
    // Split parts keep the CAD's own origin, so turn them about their pivot
    const [a, b, c] =
      robot.split === undefined ? [0, 0, 0] : turn(part.quaternion, mechanism.cad.pivot.map((p) => p * IN) as Vector3);
    poses.push({ translation: [x - a, y - b, z - c], rotation: part.quaternion });
  });
  return poses;
}

/** A point turned about the origin. */
function turn([w, x, y, z]: Pose3d["rotation"], [a, b, c]: Vector3): Vector3 {
  const tx = 2 * (y * c - z * b);
  const ty = 2 * (z * a - x * c);
  const tz = 2 * (x * b - y * a);
  return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx];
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

/** The robot by itself, with the balls in it, for the main menu's own scene: it faces `heading` (rad). */
export function drawStage(
  view: RobotSimView | null,
  robot: Config3dRobot | undefined,
  setup: RobotSetup,
  heading: number,
  stage: Field3dStage
): Field3dCommand {
  if (view === null) return { field: chooseField(), objects: [], score: null, stage };
  const [x, y, was] = view.pose;
  const [cos, sin] = [Math.cos(heading - was), Math.sin(heading - was)];
  const held = view.held.map(
    ([a, b, up]): Vector3 => [(a - x) * cos - (b - y) * sin, (a - x) * sin + (b - y) * cos, up]
  );
  const alone: RobotSimView = {
    ...view,
    pose: [0, 0, heading],
    held,
    pollen: [],
    nectarRed: [],
    nectarBlue: [],
    hives: [],
    others: []
  };
  return { ...drawField(alone, robot, setup, null), stage };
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
    view.hives.forEach(({ translation, quaternion }, i) => {
      const pose = { translation, rotation: quaternion };
      if (field === TIPPING_FIELD) objects.push({ type: "robot", model: HIVE_MODELS[i], pose, components: [] });
      else objects.push({ type: "hive", alliance: i === 0 ? "red" : "blue", pose });
    });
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
  }
  for (const spot of spots) objects.push({ type: "trajectory", color: SPOT_COLOR, poses: spotMark(spot) });
  return { field, objects, score };
}
