// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** "Find shots" on the Drive page: a shot table worked out from the robot's own numbers, to paste into its code. */

import type { RobotSetup } from "../shared/physics/robotsim/RobotSetup";
import ShotFinder, { ShotTable, shooterProblem, shotTableJava } from "../shared/physics/robotsim/ShotFinder";

/** Distances tried (in). From further away the walls are in the way. */
const NEAREST = 20;
const FURTHEST = 98;
const STEP = 6;
/** Less room than this either way needs a very steady flywheel (share). */
const TIGHT = 0.03;

export default class ShotPanel {
  private go = document.createElement("button");
  private copy = document.createElement("button");
  private words = document.createElement("div");
  private table = document.createElement("table");
  private found: ShotTable | null = null;
  private busy = false;

  constructor(
    root: HTMLElement,
    private setup: () => RobotSetup
  ) {
    const row = document.createElement("div");
    row.className = "buttons";
    this.go.type = this.copy.type = "button";
    this.go.textContent = "Find shots";
    this.go.addEventListener("click", () => this.search());
    this.copy.textContent = "Copy as Java";
    this.copy.disabled = true;
    this.copy.addEventListener("click", () => this.copyJava());
    row.append(this.go, this.copy);
    this.words.className = "note";
    this.words.hidden = true;
    this.table.className = "runs";
    this.table.hidden = true;
    root.append(row, this.words, this.table);
  }

  private say(text: string) {
    this.words.textContent = text;
    this.words.hidden = text === "";
  }

  private async search() {
    if (this.busy) return;
    const setup: RobotSetup = JSON.parse(JSON.stringify(this.setup()));
    const problem = shooterProblem(setup);
    this.found = null;
    this.table.hidden = true;
    this.copy.disabled = true;
    if (problem !== null) return this.say(problem);
    this.busy = this.go.disabled = true;
    const finder = new ShotFinder(setup);
    const table: ShotTable = { shots: [], ...finder.about() };
    let near: number | null = null;
    for (let distance = NEAREST; distance <= FURTHEST; distance += STEP) {
      this.say("Trying shots from " + distance + " in…");
      // A little at a time, so the robot keeps driving
      await new Promise((resolve) => setTimeout(resolve, 0));
      const shot = finder.find(distance, near);
      if (shot === null) continue;
      near = shot.hood;
      table.shots.push(shot);
      this.show(table);
    }
    this.busy = this.go.disabled = false;
    this.found = table;
    this.copy.disabled = table.shots.length === 0;
    this.say(this.verdict(table));
  }

  private verdict({ shots, fastest }: ShotTable): string {
    if (shots.length === 0)
      return "No shot goes in from anywhere. The flywheel may be too slow, or the hood too flat or too steep.";
    const best = shots.reduce((a, b) => (b.room > a.room ? b : a));
    const far = shots[shots.length - 1].distance;
    const first = shots[0].distance;
    let text =
      "It scores from " +
      first +
      " to " +
      far +
      " in. The easiest shot is from " +
      best.distance +
      " in: the flywheel may be " +
      (best.room * 100).toFixed(0) +
      "% off and it still goes in.";
    if (far < FURTHEST)
      text += " Further out the flywheel would have to turn faster than about " + fastest.toFixed(0) + " ticks/s.";
    return text;
  }

  private show(table: ShotTable) {
    const { shots, motor, servoName } = table;
    this.table.hidden = false;
    this.table.replaceChildren();
    const line = (cells: string[], tag: "td" | "th") => {
      const tr = document.createElement("tr");
      for (const text of cells) {
        const cell = document.createElement(tag);
        cell.textContent = text;
        tr.appendChild(cell);
      }
      this.table.appendChild(tr);
      return tr;
    };
    const hood = shots.some((s) => s.hood !== null);
    const head = line(["Inches", "Ticks/s", ...(hood ? ["Hood", "Servo"] : []), "Room"], "th");
    head.children[0].setAttribute(
      "title",
      "From the turret (or the middle of a robot without one) to the opening of your CELL, along the floor"
    );
    head.children[1].setAttribute("title", motor);
    head.lastElementChild!.setAttribute("title", "How far off the flywheel's speed may be: the ball still goes in");
    if (hood && servoName !== null) head.children[3].setAttribute("title", servoName);
    for (const s of shots) {
      const row = line(
        [
          String(s.distance),
          s.ticksPerSecond.toFixed(0),
          ...(hood ? [(s.hood ?? 0).toFixed(1) + "°", s.servo === null ? "" : s.servo.toFixed(3)] : []),
          "±" + (s.room * 100).toFixed(1) + "%"
        ],
        "td"
      );
      row.title = s.motorRpm.toFixed(0) + " RPM at the motor";
      if (s.room < TIGHT) row.className = "less";
    }
  }

  private async copyJava() {
    if (this.found === null) return;
    const text = shotTableJava(this.found);
    try {
      await navigator.clipboard.writeText(text);
      this.copy.textContent = "Copied";
    } catch {
      this.copy.textContent = "Couldn't copy";
    }
    setTimeout(() => (this.copy.textContent = "Copy as Java"), 2000);
  }
}
