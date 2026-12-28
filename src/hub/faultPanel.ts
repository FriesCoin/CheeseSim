// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** "Break something" on the Drive page: takes parts of the robot out of action, the one you pick or a surprise. */

import { FAULT_GROUPS, Fault, faultName, possibleFaults, surpriseFault } from "../shared/physics/robotsim/Faults";
import type { RobotSetup } from "../shared/physics/robotsim/RobotSetup";

/** A surprise comes this long after the button is pressed (s). */
const SOONEST = 5;
const LATEST = 45;

export default class FaultPanel {
  private broken: Fault[] = [];
  private surprise: { at: number; fault: Fault; done: boolean; shown: boolean } | null = null;
  private clock = 0;
  private select = document.createElement("select");
  private list = document.createElement("div");
  private breakIt: HTMLButtonElement;
  private fix: HTMLButtonElement;

  constructor(
    root: HTMLElement,
    private setup: () => RobotSetup,
    private send: (faults: Fault[]) => void
  ) {
    const button = (text: string, title: string, action: () => void) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.title = title;
      b.addEventListener("click", action);
      return b;
    };
    this.select.className = "wide";
    this.select.addEventListener("change", () => this.show());
    this.breakIt = button("Break it", "Take it out of action now", () => {
      const fault = possibleFaults(this.setup())[Number(this.select.value)];
      if (fault === undefined) return;
      this.add(fault);
      this.select.value = "";
      this.show();
    });
    this.fix = button("Fix everything", "Put the robot back in order", () => this.fixAll());
    const row = document.createElement("div");
    row.className = "buttons";
    row.append(
      this.breakIt,
      button(
        "Surprise me",
        "Something breaks within the next " + LATEST + " seconds. Keep playing and find out what",
        () => {
          const fault = surpriseFault(this.setup(), Math.random);
          this.surprise = {
            at: this.clock + SOONEST + Math.random() * (LATEST - SOONEST),
            fault,
            done: false,
            shown: false
          };
          this.show();
        }
      ),
      this.fix
    );
    this.list.className = "note";
    root.append(this.select, row, this.list);
    this.refresh();
  }

  /** The robot's parts changed: offer the ones it has now. */
  refresh() {
    const all = possibleFaults(this.setup());
    const key = JSON.stringify(all);
    if (this.select.dataset.key !== key) {
      this.select.dataset.key = key;
      this.select.replaceChildren(new Option("Choose what breaks…", ""));
      for (const { kind, label } of FAULT_GROUPS) {
        const group = document.createElement("optgroup");
        group.label = label;
        all.forEach((fault, i) => {
          if (fault.kind === kind) group.appendChild(new Option(fault.device || "Battery", String(i)));
        });
        if (group.children.length > 0) this.select.appendChild(group);
      }
      const there = (f: Fault) => all.some((o) => o.kind === f.kind && o.device === f.device);
      if (!this.broken.every(there)) {
        this.broken = this.broken.filter(there);
        this.send(this.broken);
      }
    }
    this.show();
  }

  /** @param clock Sim clock (s): a surprise waits while the sim does. */
  update(clock: number) {
    this.clock = clock;
    if (this.surprise === null || this.surprise.done || clock < this.surprise.at) return;
    this.surprise.done = true;
    this.add(this.surprise.fault);
    this.show();
  }

  /** What the driver knows is broken, for the readouts over the field. */
  known(): string[] {
    const hidden = this.hidden();
    return this.broken.filter((f) => f !== hidden).map(faultName);
  }

  private hidden(): Fault | null {
    return this.surprise !== null && this.surprise.done && !this.surprise.shown ? this.surprise.fault : null;
  }

  private add(fault: Fault) {
    this.broken = [...this.broken.filter((f) => f.kind !== fault.kind || f.device !== fault.device), fault];
    this.send(this.broken);
  }

  private fixAll() {
    this.broken = [];
    this.surprise = null;
    this.send([]);
    this.show();
  }

  private show() {
    this.breakIt.disabled = this.select.value === "";
    this.fix.disabled = this.broken.length === 0 && this.surprise === null;
    this.list.replaceChildren();
    const line = (text: string) => {
      const div = document.createElement("div");
      div.textContent = text;
      this.list.appendChild(div);
      return div;
    };
    for (const name of this.known()) line(name + ".");
    if (this.surprise !== null && !this.surprise.done) line("Something will break soon…");
    if (this.hidden() !== null) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "quiet";
      more.textContent = "Show me";
      more.addEventListener("click", () => {
        this.surprise!.shown = true;
        this.show();
      });
      line("Something broke. Can you tell what? ").appendChild(more);
    }
    this.list.hidden = this.list.children.length === 0;
  }
}
