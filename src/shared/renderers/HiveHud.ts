// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The bar over the 3D field: how many balls each HIVE's raised CELL holds, how many more POLLEN tip it, and a callout with
 * confetti when one does. Drag it to move it; double-click to put it back. Styles: www/hive-hud.css.
 */

import { CELL_HALF_WIDTH, CELL_MOUTH_DISTANCE, CELL_NEAR } from "../physics/GamePresets";
import { GAME_PIECES, IN } from "../physics/RobotConstants";
import { TIP_GRAMS } from "../physics/TeleopWorld";
import { TEAM } from "../team";
import type { Field3dCommand, Field3dRobot } from "./Field3dRenderer";

type Alliance = "red" | "blue";
type HiveLoad = {
  balls: number;
  /** POLLEN still needed to tip it (0 = heavy enough). */
  toTip: number;
  /** Which end of the bar is up: it changes when the HIVE tips. */
  raised: 1 | -1;
};

/** How far below and above the pivot a ball in a CELL can be, square to the bar (m). */
const CELL_BOTTOM = -3 * IN;
const CELL_TOP = 14 * IN;
/** How long the "HIVE tipped" callout stays (ms), and its confetti pieces. */
const TIP_CALLOUT_MS = 2800;
const CONFETTI = 36;
const HIDDEN_KEY = "cheesescope.hiveBarHidden";

type Vec = [number, number, number];

/** Rotates a vector by the inverse of a [w, x, y, z] quaternion. */
function unrotate(v: Vec, q: [number, number, number, number]): Vec {
  const [w, x, y, z] = [q[0], -q[1], -q[2], -q[3]];
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

/** Counts the balls drawn inside the raised CELL's tray. */
function loadOf(hive: Field3dRobot, command: Field3dCommand): HiveLoad {
  const { translation: pivot, rotation } = hive.pose;
  // The raised CELL is on the side where the bar's own +X axis points up (or -X if it points down)
  const raised = 2 * (rotation[1] * rotation[3] - rotation[0] * rotation[2]) >= 0 ? 1 : -1;
  let grams = 0;
  let balls = 0;
  for (const object of command.objects) {
    if (object.type !== "gamePiece") continue;
    const mass = object.variant.startsWith("Nectar") ? GAME_PIECES.nectar.massGrams : GAME_PIECES.pollen.massGrams;
    for (const { translation: piece } of object.poses) {
      const [x, y, z] = unrotate([piece[0] - pivot[0], piece[1] - pivot[1], piece[2] - pivot[2]], rotation);
      const along = x * raised;
      if (along < CELL_NEAR || along > CELL_MOUTH_DISTANCE || Math.abs(y) > CELL_HALF_WIDTH) continue;
      if (z < CELL_BOTTOM || z > CELL_TOP) continue;
      grams += mass;
      balls++;
    }
  }
  const toTip = Math.max(0, Math.ceil((TIP_GRAMS - grams) / GAME_PIECES.pollen.massGrams - 1e-6));
  return { balls, toTip, raised };
}

/** Both HIVEs' loads, or null when this field has no tipping HIVEs. */
export function hiveLoads(command: Field3dCommand): Record<Alliance, HiveLoad> | null {
  const find = (model: string) =>
    command.objects.find((o): o is Field3dRobot => o.type === "robot" && o.model === model);
  const red = find("BioBuzz HIVE Red");
  const blue = find("BioBuzz HIVE Blue");
  if (red === undefined || blue === undefined) return null;
  return { red: loadOf(red, command), blue: loadOf(blue, command) };
}

function sideHtml(alliance: Alliance, load: HiveLoad): string {
  const note = load.toTip === 0 ? "Tipping" : load.toTip + " more to tip";
  return (
    `<div class="side ${alliance}${load.toTip === 0 ? " ready" : ""}"><span class="big">${load.balls}</span>` +
    `<span class="note">${note}</span></div>`
  );
}

/** Paper scraps that burst up from one alliance's end of the bar. */
function confettiHtml(alliance: Alliance): string {
  const colors = [alliance === "red" ? "#ff8379" : "#7fb0ff", TEAM.green, TEAM.purple, "#fff"];
  return Array.from({ length: CONFETTI }, (_, i) => {
    const x = (Math.random() - 0.5) * 420;
    const y = -120 - Math.random() * 260;
    return (
      `<i style="--x:${x.toFixed(0)};--y:${y.toFixed(0)};--r:${(Math.random() * 1440 - 720).toFixed(0)}deg;` +
      `background:${colors[i % colors.length]};animation-delay:${(Math.random() * 0.12).toFixed(2)}s"></i>`
    );
  }).join("");
}

export default class HiveHud {
  private root = document.createElement("div");
  private content = document.createElement("div");
  private toggle = document.createElement("button");
  private hidden = false;
  private lastHtml = "";
  private lastUpdate = 0;
  private lastRaised: Record<Alliance, number> | null = null;
  private tippedAt = { red: -Infinity, blue: -Infinity };

  constructor(private container: HTMLElement) {
    try {
      this.hidden = localStorage.getItem(HIDDEN_KEY) === "1";
    } catch {}
    this.root.className = "hive-hud";
    this.root.hidden = true;
    this.content.className = "content";
    this.root.append(this.content);
    this.enablePointer();
    this.toggle.className = "hive-hud-toggle quiet";
    this.toggle.hidden = true;
    this.toggle.addEventListener("click", () => {
      this.hidden = !this.hidden;
      try {
        localStorage.setItem(HIDDEN_KEY, this.hidden ? "1" : "0");
      } catch {}
      this.toggle.blur(); // Keep the driving keys off the button
    });
    container.append(this.root, this.toggle);
  }

  update(command: Field3dCommand) {
    const loads = hiveLoads(command);
    this.toggle.hidden = loads === null;
    this.root.hidden = loads === null || this.hidden;
    if (loads === null) return;
    this.toggle.textContent = this.hidden ? "Show HIVE bar" : "Hide HIVE bar";
    this.toggle.classList.toggle("needs-show", this.hidden);
    const pills = this.watchTips(loads)
      .map((side) => `<span class="pill ${side}">${side === "red" ? "Red" : "Blue"} HIVE tipped!</span>`)
      .join("");
    const html =
      `<div class="pills">${pills}</div><div class="bar">${sideHtml("red", loads.red)}` +
      `<div class="mid">Balls in the raised CELL</div>${sideHtml("blue", loads.blue)}</div>`;
    if (html === this.lastHtml) return;
    this.lastHtml = html;
    this.content.innerHTML = html;
  }

  /** The HIVEs that tipped a moment ago; a new one gets its confetti. */
  private watchTips(loads: Record<Alliance, HiveLoad>): Alliance[] {
    const now = performance.now();
    const last = now - this.lastUpdate < 500 ? this.lastRaised : null;
    this.lastRaised = { red: loads.red.raised, blue: loads.blue.raised };
    this.lastUpdate = now;
    return (["red", "blue"] as const).filter((alliance) => {
      if (last !== null && last[alliance] !== loads[alliance].raised) {
        this.tippedAt[alliance] = now;
        const burst = document.createElement("div");
        burst.className = "burst " + alliance;
        burst.innerHTML = confettiHtml(alliance);
        this.root.append(burst);
        setTimeout(() => burst.remove(), TIP_CALLOUT_MS);
      }
      return now - this.tippedAt[alliance] < TIP_CALLOUT_MS;
    });
  }

  /** Drag to move (kept inside the view), double-click to put it back. */
  private enablePointer() {
    const root = this.root;
    let drag: { x: number; y: number; left: number; top: number } | null = null;
    root.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const box = root.getBoundingClientRect();
      const view = this.container.getBoundingClientRect();
      drag = { x: event.clientX, y: event.clientY, left: box.left - view.left, top: box.top - view.top };
      root.setPointerCapture(event.pointerId);
      event.stopPropagation();
    });
    root.addEventListener("pointermove", (event) => {
      if (drag === null) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!root.classList.contains("moved") && Math.hypot(dx, dy) < 4) return;
      root.classList.add("moved");
      root.style.left = Math.max(0, Math.min(this.container.clientWidth - root.offsetWidth, drag.left + dx)) + "px";
      root.style.top = Math.max(0, Math.min(this.container.clientHeight - root.offsetHeight, drag.top + dy)) + "px";
    });
    const end = () => (drag = null);
    root.addEventListener("pointerup", end);
    root.addEventListener("pointercancel", end);
    root.addEventListener("dblclick", () => {
      root.classList.remove("moved");
      root.style.left = root.style.top = "";
    });
    // Keep the canvas from also orbiting or zooming under the bar
    for (const type of ["mousedown", "wheel", "contextmenu"]) {
      root.addEventListener(type, (event) => event.stopPropagation());
    }
  }
}
