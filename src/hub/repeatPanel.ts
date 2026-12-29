// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** "Test an autonomous" on the Drive page: one line per run, and what they say together. */

import RepeatTest, { summarize } from "../shared/physics/robotsim/RepeatTest";

const COUNTS = [5, 10, 20];

export default class RepeatPanel {
  private count = COUNTS[1];
  private go = document.createElement("button");
  private table = document.createElement("table");
  private words = document.createElement("div");
  private counts: HTMLButtonElement[];
  private drawn = "";

  /** @param end Stops it, like STOP on the Driver Station (which is out of sight from here). */
  constructor(
    root: HTMLElement,
    private test: RepeatTest,
    begin: (count: number) => void,
    end: () => void
  ) {
    const pick = document.createElement("div");
    pick.className = "segmented";
    pick.role = "group";
    pick.ariaLabel = "How often";
    this.counts = COUNTS.map((count) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = count + " times";
      b.addEventListener("click", () => {
        this.count = count;
        this.refresh(this.blocked);
      });
      pick.appendChild(b);
      return b;
    });
    this.go.type = "button";
    this.go.addEventListener("click", () => (this.test.isOn() ? end() : begin(this.count)));
    const row = document.createElement("div");
    row.className = "buttons";
    row.appendChild(this.go);
    this.table.className = "runs";
    this.words.className = "note";
    root.append(pick, row, this.words, this.table);
  }

  private blocked = "";

  /** @param blocked Why it can't start now ("" = it can). */
  refresh(blocked: string) {
    this.blocked = blocked;
    const on = this.test.isOn();
    const runs = this.test.getRuns();
    const key = JSON.stringify([blocked, on, this.count, runs]);
    if (key === this.drawn) return;
    this.drawn = key;
    this.counts.forEach((b, i) => {
      b.classList.toggle("active", COUNTS[i] === this.count);
      b.disabled = on;
    });
    this.go.disabled = !on && blocked !== "";
    this.go.textContent = on ? "■ STOP" : "Run it " + this.count + " times";
    this.go.title = on ? "Ends the test (Esc)" : "";
    this.go.classList.toggle("stop", on);
    const sum = summarize(runs);
    const now = on ? "Run " + (runs.length + 1) + " of " + this.test.getCount() + ". " : "";
    this.words.textContent =
      sum === null
        ? on
          ? now + "It starts on the exact spot, the others a little off."
          : blocked
        : now + sum.words + " Average " + sum.average.toFixed(1) + " points.";
    this.words.hidden = this.words.textContent === "";
    this.table.hidden = runs.length === 0;
    this.table.replaceChildren();
    if (runs.length === 0) return;
    const line = (cells: string[], tag: "td" | "th", title = "") => {
      const tr = document.createElement("tr");
      tr.title = title;
      for (const text of cells) {
        const cell = document.createElement(tag);
        cell.textContent = text;
        tr.appendChild(cell);
      }
      this.table.appendChild(tr);
      return tr;
    };
    line(["Run", "Points", "TIPs", "LEAVE, PARK", "Shots in", "Done at"], "th");
    runs.forEach((run, i) => {
      const done = run.error !== null ? "crashed" : run.ended === null ? "0:30" : run.ended.toFixed(1) + " s";
      const row = line(
        [
          String(i + 1),
          String(run.points),
          String(run.tips),
          String(run.leavePark),
          run.scored + " of " + run.fired,
          done
        ],
        "td",
        run.error ?? ""
      );
      if (sum !== null && run.points < sum.most) row.className = "less";
    });
  }
}
