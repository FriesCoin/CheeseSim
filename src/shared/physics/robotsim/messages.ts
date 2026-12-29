// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Messages between the page and the process that runs the robot (src/main/robotSim). */

import type { CodeLine } from "../../codeErrors";
import type { Alliance } from "../GamePresets";
import type { BotPhase, BotPlan } from "./Bots";
import type { RobotSetup } from "./RobotSetup";
import type { RobotSimView } from "./RobotSim";

export type StartPose = { x: number; y: number; headingDeg: number };

export type OpModeInfo = { name: string; group: string; auto: boolean; cls: string };

export type ToSim =
  | { t: "project"; folder: string }
  | { t: "readConfig"; path: string }
  | { t: "setup"; setup: RobotSetup; start: StartPose }
  /** Builds the project and loads it (also after a setup change: the code finds its hardware when it loads). */
  | { t: "build" }
  | { t: "init"; cls: string; name: string }
  | { t: "start" }
  | { t: "stop" }
  /** Both controllers in the order Runner.gamepad reads (sticks, buttons as numbers, type). */
  | { t: "pad"; a: number[]; b: number[] }
  | { t: "jog"; device: string; value: number | null }
  /** Share of the battery that is already gone (0 to 1). Restocking the field charges it again. */
  | { t: "used"; share: number }
  /** Other robots on the field, and what the match is at for them (`left` = seconds until that ends). */
  | { t: "others"; me: Alliance; plan: BotPlan }
  | { t: "phase"; phase: BotPhase; left: number }
  | { t: "newMatch"; played?: { share: number; seed: number } }
  /** The human player puts a NECTAR in the LOADING ZONE. `spot` 0 to 4: where in it. */
  | { t: "nectar"; alliance: Alliance; spot: number }
  | { t: "place"; start: StartPose }
  /** New POLLEN in the robot. */
  | { t: "refill" }
  | { t: "run"; on: boolean }
  /** The window is gone: end the robot code, a build, and yourself. */
  | { t: "end" };

export type FromSim =
  | { t: "project"; folder: string; name: string; configs: { name: string; path: string }[] }
  | { t: "config"; name: string; xml: string }
  | { t: "status"; s: "off" | "building" | "starting" | "ready" | "error"; text: string; detail?: string }
  /** A file of the project's code was saved. */
  | { t: "saved" }
  | { t: "ready"; ops: OpModeInfo[]; devices: string[] }
  | { t: "state"; s: "init" | "running" | "stopped"; name: string; err?: string; stack?: string; at?: CodeLine }
  | { t: "tel"; lines: string[] }
  /** The code called gamepad.rumble(...) or setLedColor(...). Steps of [big motor, small motor, ms] and [r, g, b, ms]: 0 to 255, -1 ms = on. */
  | { t: "rumble"; user: 1 | 2; steps: [number, number, number][] }
  | { t: "led"; user: 1 | 2; steps: [number, number, number, number][] }
  /** Dashboards the code started, and their pages (an empty list = the code ended). */
  | { t: "dash"; list: { name: string; url: string }[] }
  | { t: "log"; lv: number; tag: string; s: string }
  | { t: "view"; v: RobotSimView };
