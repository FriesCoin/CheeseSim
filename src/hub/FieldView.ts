// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** The 3D field with the readouts over it. */

import type { Config3dRobot } from "../shared/CheeseScopeAssets";
import type { LiveScore } from "../shared/physics/FieldScore";
import type { RobotSetup } from "../shared/physics/robotsim/RobotSetup";
import type { RobotSimView } from "../shared/physics/robotsim/RobotSim";
import type { Spot } from "../shared/physics/robotsim/spots";
import Field3dRenderer from "../shared/renderers/Field3dRenderer";
import type CodeDrawing from "./CodeDrawing";
import { padIconSvg, padMessage } from "./gamepadLight";
import type { Pad } from "./gamepads";
import { drawField } from "./simField";

export type Hud = {
  pads: Pad[];
  opMode: { name: string; state: "init" | "running" | "stopped"; seconds: number } | null;
  chips: string[];
  warnings: string[];
  telemetry: string;
};

/** How often the readouts are written again (ms). */
const HUD_MS = 66;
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
  /** What the last frame was drawn from: an unchanged robot isn't worked out again. */
  private last: { inputs: unknown[]; command: ReturnType<typeof drawField> } | null = null;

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

  render(
    view: RobotSimView | null,
    robot: Config3dRobot | undefined,
    setup: RobotSetup,
    score: LiveScore | null,
    hud: Hud,
    ghost: [number, number, number] | null = null
  ) {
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
      `<div class="row stats">${chips.map((chip) => `<span>${esc(chip)}</span>`).join("")}</div>` +
      warnings.map((warning) => `<div class="notice">${esc(warning)}</div>`).join("") +
      (telemetry === "" ? "" : `<pre class="telemetry">${esc(telemetry)}</pre>`);
    if (html === this.lastHud) return;
    this.lastHud = html;
    this.hud.innerHTML = html;
  }
}
