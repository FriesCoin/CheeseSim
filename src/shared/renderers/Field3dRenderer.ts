// Copyright (c) 2021-2026 Littleton Robotics
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import type { GraphicsMode } from "../Preferences";
import type { Pose3d } from "../geometry";
import type { LiveScore } from "../physics/FieldScore";
import Field3dRendererImpl from "./Field3dRendererImpl";
import MatchHud from "./MatchHud";

/** What the 3D field draws. Poses are in the field model's own frame (GamePresets.simToLogTranslation). */
export type Field3dCommand = {
  /** Field id (CheeseSimAssets). */
  field: string;
  objects: Field3dObject[];
  /** The scoreboard (null = nothing to score yet). */
  score: LiveScore | null;
  /** Not the field but the main menu's own scene (MenuStage.ts): only the objects, in the middle. */
  stage?: Field3dStage;
};

export type Field3dStage = {
  /** How far the wheel of cheese has turned, and the robot on it (rad). */
  turn: number;
  /** The menu's page: each has its own view. */
  page: string;
  /** How much of the picture the menu covers, from the left (0 to 1). */
  aside: number;
};

export type Field3dRobot = { type: "robot"; model: string; pose: Pose3d; components: Pose3d[] };
export type Field3dPieces = {
  type: "gamePiece";
  variant: string;
  poses: Pose3d[];
  /** When these poses are from (s): lets balls tell free flight from rolling. */
  time: number;
};
export type Field3dTrail = { type: "trajectory"; color: string; poses: Pose3d[] };
/** Another run of your robot, see-through. The frame's sizes are in meters; `ahead` = its middle in front of the pose. */
export type Field3dGhost = { type: "ghost"; pose: Pose3d; frame: { length: number; width: number; ahead: number } };
/** A HIVE bar: the field model's own, or a drawn one. (The older "sim field" has them as robots.) */
export type Field3dHive = { type: "hive"; alliance: "red" | "blue"; pose: Pose3d };
/** Another robot in the match. */
export type Field3dBot = {
  type: "bot";
  name: string;
  alliance: "red" | "blue";
  pose: Pose3d;
  holding: number;
  nectar: number;
};
export type Field3dObject = Field3dRobot | Field3dPieces | Field3dTrail | Field3dGhost | Field3dHive | Field3dBot;

/** The 3D field in a page: makes the engine for the graphics quality chosen, and again when that changes. */
export default class Field3dRenderer {
  private canvas: HTMLCanvasElement;
  private container: HTMLElement;
  private alert: HTMLElement;
  private spinner: HTMLElement;
  private engine: Field3dRendererImpl | null = null;
  private mode: GraphicsMode | null = null;
  private hertz = 0;
  private hud: MatchHud;
  /** A saved view, until there is an engine to give it to. */
  private camera: unknown = null;

  constructor(root: HTMLElement) {
    this.canvas = root.getElementsByClassName("field-3d-canvas")[0] as HTMLCanvasElement;
    this.container = root.getElementsByClassName("field-3d-canvas-container")[0] as HTMLElement;
    this.alert = root.getElementsByClassName("field-3d-alert")[0] as HTMLElement;
    this.spinner = root.getElementsByClassName("field-3d-loading")[0] as HTMLElement;
    this.hud = new MatchHud(this.container);
  }

  /** Where the camera is. */
  saveState(): unknown {
    return this.engine?.saveState() ?? this.camera;
  }

  restoreState(state: unknown) {
    if (this.engine === null) this.camera = state;
    else this.engine.restoreState(state);
  }

  setCamera(index: number) {
    this.engine?.setCamera(index);
  }

  getCamera(): number | null {
    return this.engine?.getCamera() ?? null;
  }

  setFov(fov: number) {
    this.engine?.setFov(fov);
  }

  speed(): ReturnType<Field3dRendererImpl["speed"]> | null {
    return this.engine?.speed() ?? null;
  }

  /** There is a picture of what it shows, with the robot in it. */
  isReady(): boolean {
    return this.engine?.isReady() ?? false;
  }

  /** While a match is on, the picture's quality stays as it is. */
  hold(on: boolean) {
    this.engine?.hold(on);
  }

  /** How many pictures a second the screen shows. */
  setScreen(hertz: number) {
    this.hertz = hertz;
    this.engine?.setScreen(hertz);
  }

  /** A picture to lay on the floor of the field (null = none). */
  setFloor(canvas: HTMLCanvasElement | null, version: number) {
    this.engine?.setFloor(canvas, version);
  }

  /** Changing the quality needs a new WebGL canvas. */
  private useMode(mode: GraphicsMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    const camera = this.saveState();
    this.engine?.stop();
    const canvas = document.createElement("canvas");
    canvas.className = this.canvas.className;
    this.canvas.replaceWith(canvas);
    this.canvas = canvas;
    this.engine = new Field3dRendererImpl(mode, canvas, this.container, this.alert, this.spinner);
    this.engine.setScreen(this.hertz);
    if (camera !== null) this.engine.restoreState(camera);
  }

  render(command: Field3dCommand) {
    if (window.preferences === null) return;
    this.useMode(window.preferences.graphics);
    this.engine?.render(command);
    this.hud.update(command.score);
  }
}
