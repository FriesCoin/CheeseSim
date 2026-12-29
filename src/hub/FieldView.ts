// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** The 3D field with the readouts over it. */

import type { Config3dRobot } from "../shared/CheeseSimAssets";
import type { LiveScore } from "../shared/physics/FieldScore";
import type { RobotSetup } from "../shared/physics/robotsim/RobotSetup";
import type { RobotSimView } from "../shared/physics/robotsim/RobotSim";
import type { Spot } from "../shared/physics/robotsim/spots";
import Field3dRenderer, { Field3dCommand } from "../shared/renderers/Field3dRenderer";
import type CodeDrawing from "./CodeDrawing";
import { padIconSvg, padMessage } from "./gamepadLight";
import type { Pad } from "./gamepads";
import { drawField, drawStage } from "./simField";

export type Hud = {
  pads: Pad[];
  opMode: { name: string; state: "init" | "running" | "stopped"; seconds: number } | null;
  chips: string[];
  warnings: string[];
  telemetry: string;
};

/** How often the readouts are written again (ms). */
const HUD_MS = 66;
/** Too slow to drive with (frames a second), and fast enough again. It has to last a while before anything is said (ms). */
const TOO_SLOW = 40;
const FAST_ENOUGH = 50;
const LASTS_MS = 3000;
const SPEED_KEY = "cheesescope.frameRate";
/** On the main menu the robot turns once in this time (ms). At first it looks past you, at the menu (rad). */
const TURN_MS = 48000;
const FACING = -0.62;
/** (The 2: the world around the field is new, so everyone starts from the new spot once.) */
const CAMERA_KEY = "cheesescope.camera2";

const esc = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
const clock = (seconds: number) =>
  Math.floor(seconds / 60) +
  ":" +
  Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0");

export default class FieldView {
  private spots: Spot[] = [];
  private field: Field3dRenderer;
  private hud: HTMLElement;
  private lastHud = "";
  private hudAt = 0;
  private lastNews = "";
  private hidden = false;
  /** The main menu's page, while it is open. */
  private menu: { page: string; aside: number } | null = null;
  private resting = false;
  /** How far the robot has turned on its wheel (rad). */
  private turned = 0;
  private turnedAt = 0;
  /** The frame rate: always there if you asked for it, else only when it is too slow. */
  private showSpeed = localStorage.getItem(SPEED_KEY) === "on";
  private isSlow = false;
  private speedChangedAt = 0;
  private hertz = 0;
  /** How long the page itself works on a frame (ms). */
  private pageMs = 0;
  /** What the last frame was drawn from: an unchanged robot isn't worked out again. */
  private last: { inputs: unknown[]; command: Field3dCommand } | null = null;
  private lastStage: { inputs: unknown[]; command: Field3dCommand } | null = null;

  constructor(
    private root: HTMLElement,
    private drawing: CodeDrawing
  ) {
    this.field = new Field3dRenderer(root);
    this.hud = root.getElementsByClassName("hud")[0] as HTMLElement;
    this.savedCamera();
    window.addEventListener("beforeunload", () => {
      const camera = this.field.saveState();
      if (camera !== null) localStorage.setItem(CAMERA_KEY, JSON.stringify(camera));
    });
  }

  /** Looks from where you left it. */
  private savedCamera() {
    try {
      const camera = JSON.parse(localStorage.getItem(CAMERA_KEY) ?? "null");
      if (camera !== null) this.field.restoreState(camera);
    } catch {
      // Not a camera: start from the usual spot
    }
  }

  /** Marks these places on the tiles. */
  showSpots(spots: Spot[]) {
    this.spots = spots;
  }

  /** The window was minimized, or is back. */
  setHidden(hidden: boolean) {
    this.hidden = hidden;
  }

  /** Gives the field the keyboard (and takes it from the button just pressed). */
  focus() {
    this.root.focus();
  }

  setCamera(index: number) {
    this.field.setCamera(index);
  }

  getCamera(): number | null {
    return this.field.getCamera();
  }

  setFov(fov: number) {
    this.field.setFov(fov);
  }

  /**
   * Shows the main menu's own scene instead of the field (null = the field again).
   * @param aside How much of it the menu covers, from the left (0 to 1).
   */
  setMenu(page: string | null, aside = 0) {
    if (page !== null && this.menu === null) this.turned = 0;
    this.menu = page === null ? null : { page, aside };
  }

  /** Nobody is at the menu: nothing moves until somebody is. */
  rest(on: boolean) {
    this.resting = on;
  }

  /** There is a picture of the field or the menu's scene, with the robot in it. */
  isReady(): boolean {
    return this.field.isReady();
  }

  /** While robot code runs, the picture's quality stays as it is. */
  hold(on: boolean) {
    this.field.hold(on);
  }

  setScreen(hertz: number) {
    this.hertz = hertz;
    this.field.setScreen(hertz);
  }

  took(ms: number) {
    // (The longest ones count: most frames there is nothing to do)
    this.pageMs = Math.max(ms, this.pageMs * 0.98);
  }

  /** The frame rate is always shown. */
  showsSpeed(): boolean {
    return this.showSpeed;
  }

  toggleSpeed() {
    this.showSpeed = !this.showSpeed;
    localStorage.setItem(SPEED_KEY, this.showSpeed ? "on" : "off");
  }

  private speed(now: number): string[] {
    const speed = this.field.speed();
    const fps = speed?.fps ?? null;
    if (speed === null || fps === null) return [];
    if (this.isSlow ? fps < FAST_ENOUGH : fps > TOO_SLOW) this.speedChangedAt = now;
    else if (now - this.speedChangedAt > LASTS_MS) {
      this.isSlow = !this.isSlow;
      this.speedChangedAt = now;
    }
    if (!this.isSlow && !this.showSpeed) return [];
    const parts = [speed.how, "screen " + this.hertz + " Hz", "page " + this.pageMs.toFixed(1) + " ms"];
    if (speed.chipMs !== null) parts.push("chip " + speed.chipMs.toFixed(1) + " ms");
    return [Math.round(fps) + " frames a second (" + parts.join(", ") + ")"];
  }

  render(
    view: RobotSimView | null,
    robot: Config3dRobot | undefined,
    setup: RobotSetup,
    score: LiveScore | null,
    hud: Hud,
    ghost: [number, number, number] | null = null
  ) {
    if (this.menu !== null) {
      this.field.setFloor(null, 0);
      this.field.render(this.stage(view, robot, setup, this.menu));
      return;
    }
    const inputs = [view, robot, setup, window.assets, ghost?.join(), JSON.stringify(this.spots)];
    if (this.last === null || inputs.some((input, i) => input !== this.last!.inputs[i])) {
      this.last = { inputs, command: drawField(view, robot, setup, score, ghost, this.spots) };
    }
    this.last.command.score = score;
    // Behind a dashboard, or minimized: nobody sees it
    if (this.hidden || this.root.clientWidth === 0) return;
    this.field.setFloor(this.drawing.get(), this.drawing.version);
    this.field.render(this.last.command);
    this.showHud(hud);
  }

  /** What the main menu's scene shows now. */
  private stage(
    view: RobotSimView | null,
    robot: Config3dRobot | undefined,
    setup: RobotSetup,
    { page, aside }: { page: string; aside: number }
  ): Field3dCommand {
    const now = performance.now();
    if (!this.resting && !window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      this.turned = (this.turned + (Math.min(100, now - this.turnedAt) / TURN_MS) * 2 * Math.PI) % (2 * Math.PI);
    this.turnedAt = now;
    const inputs = [robot, setup, window.assets, page, aside, this.turned, view === null];
    if (this.lastStage === null || inputs.some((input, i) => input !== this.lastStage!.inputs[i]))
      this.lastStage = {
        inputs,
        command: drawStage(view, robot, setup, FACING + this.turned, { turn: this.turned, page, aside })
      };
    return this.lastStage.command;
  }

  private showHud({ pads, opMode, chips, warnings, telemetry }: Hud) {
    const state =
      opMode === null
        ? ""
        : opMode.state === "init"
        ? "Init"
        : opMode.state === "running"
        ? "Running " + clock(opMode.seconds)
        : "Stopped";
    // The numbers change all the time: as often as one can read them is enough. News comes at once
    const news = [state, opMode?.name, pads.length, ...warnings].join();
    const now = performance.now();
    if (now - this.hudAt < HUD_MS && news === this.lastNews) return;
    this.hudAt = now;
    this.lastNews = news;
    const html =
      '<div class="pads">' +
      pads
        .map(
          ({ user, status }) =>
            `<div class="pad ${status.active ? "live" : "ready"}${
              status.rumble > 0.02 ? " rumbling" : ""
            }">${padIconSvg(status)}<span><b>gamepad${user}</b> ` + `${esc(padMessage(status))}</span></div>`
        )
        .join("") +
      "</div>" +
      (opMode === null
        ? ""
        : `<div class="row op"><span class="${opMode.state}">${esc(opMode.name)}: ${state}</span></div>`) +
      `<div class="row stats">${[...chips, ...this.speed(now)]
        .map((chip) => `<span>${esc(chip)}</span>`)
        .join("")}</div>` +
      warnings.map((warning) => `<div class="notice">${esc(warning)}</div>`).join("") +
      (telemetry === "" ? "" : `<pre class="telemetry">${esc(telemetry)}</pre>`);
    if (html === this.lastHud) return;
    this.lastHud = html;
    this.hud.innerHTML = html;
  }
}
