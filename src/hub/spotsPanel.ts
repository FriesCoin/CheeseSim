// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** "Mark spots" on the Drive page: where the robot is, and the places marked while driving. */

import type { Alliance } from "../shared/physics/GamePresets";
import { Spot, SpotFrame, spotIn, spotsJava } from "../shared/physics/robotsim/spots";

const SAVED_KEY = "cheesescope.spots";
const MOST = 40;

type Saved = { frame: SpotFrame; spots: Spot[] };

function load(): Saved {
  try {
    const saved = JSON.parse(window.localStorage.getItem(SAVED_KEY) ?? "null");
    const valid = (s: any) =>
      typeof s?.name === "string" &&
      [s.x, s.y, s.headingDeg].every((n) => typeof n === "number" && isFinite(n)) &&
      (s.alliance === "red" || s.alliance === "blue");
    return {
      frame: saved?.frame === "ftc" ? "ftc" : "pedro",
      spots: Array.isArray(saved?.spots) ? saved.spots.filter(valid).slice(0, MOST) : []
    };
  } catch {
    return { frame: "pedro", spots: [] };
  }
}

/** 359.9 is shown as 0°, not as 360°. */
const whole = (heading: number) => (Math.round(heading) % 360) + "°";

export default class SpotsPanel {
  private saved = load();
  private now: Omit<Spot, "name"> | null = null;
  private here = document.createElement("div");
  private list = document.createElement("table");
  private mark = document.createElement("button");
  private copies: HTMLButtonElement[];
  private still = true;

  /** @param go Puts the robot on a spot. */
  constructor(
    root: HTMLElement,
    private go: (spot: Spot) => void
  ) {
    const row = document.createElement("label");
    row.className = "form-row select";
    const label = document.createElement("span");
    label.textContent = "Coordinates";
    const frame = document.createElement("select");
    frame.add(new Option("Pedro Pathing", "pedro"));
    frame.add(new Option("FTC, Road Runner", "ftc"));
    frame.value = this.saved.frame;
    frame.addEventListener("change", () => {
      this.saved.frame = frame.value as SpotFrame;
      this.changed();
    });
    row.append(label, frame);

    this.here.className = "spot-here";
    this.mark.type = "button";
    this.mark.textContent = "Mark this spot (M)";
    this.mark.addEventListener("click", () => this.add());
    this.copies = (["red", "blue"] as const).map((alliance) => {
      const b = document.createElement("button");
      b.type = "button";
      const text = "Copy for " + alliance;
      b.textContent = text;
      b.title = "Java constants. Spots marked on the other side are turned around";
      b.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(spotsJava(this.saved.spots, this.saved.frame, alliance));
          b.textContent = "Copied";
        } catch {
          b.textContent = "Couldn't copy";
        }
        setTimeout(() => (b.textContent = text), 2000);
      });
      return b;
    });
    const buttons = document.createElement("div");
    buttons.className = "buttons";
    buttons.append(this.mark);
    const copy = document.createElement("div");
    copy.className = "buttons";
    copy.append(...this.copies);
    this.list.className = "runs spots";
    root.append(row, this.here, buttons, this.list, copy);
    this.draw();
  }

  /** Where they are, for the marks on the field. */
  spots(): Spot[] {
    return this.saved.spots;
  }

  /** @param still The robot may be moved by hand: no OpMode runs. */
  update(at: { x: number; y: number; heading: number }, alliance: Alliance, still: boolean) {
    this.now = { x: at.x, y: at.y, headingDeg: (at.heading * 180) / Math.PI, alliance };
    const [x, y, heading] = spotIn(this.saved.frame, this.now);
    const text = `The robot is at ${x.toFixed(1)}, ${y.toFixed(1)}, facing ${whole(heading)}`;
    if (this.here.textContent !== text) this.here.textContent = text;
    if (still === this.still) return;
    this.still = still;
    this.list.querySelectorAll<HTMLButtonElement>(".go").forEach((b) => (b.disabled = !still));
  }

  add() {
    if (this.now === null || this.saved.spots.length >= MOST) return;
    let n = this.saved.spots.length + 1;
    while (this.saved.spots.some((s) => s.name === "Spot " + n)) n++;
    this.saved.spots.push({ name: "Spot " + n, ...this.now });
    this.changed();
  }

  private changed() {
    this.save();
    this.draw();
  }

  private save() {
    try {
      window.localStorage.setItem(SAVED_KEY, JSON.stringify(this.saved));
    } catch {
      // Not remembered, but still there until the app closes
    }
  }

  private draw() {
    this.copies.forEach((b) => (b.hidden = this.saved.spots.length === 0));
    this.list.hidden = this.saved.spots.length === 0;
    this.list.replaceChildren(
      ...this.saved.spots.map((spot, i) => {
        const row = document.createElement("tr");
        const cell = (...content: (Node | string)[]) => {
          const td = document.createElement("td");
          td.append(...content);
          row.append(td);
        };
        const name = document.createElement("input");
        name.value = spot.name;
        name.maxLength = 30;
        name.setAttribute("aria-label", "Name of this spot");
        name.addEventListener("change", () => {
          spot.name = name.value;
          this.save();
        });
        const button = (text: string, title: string, className: string, action: () => void) => {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = text;
          b.title = title;
          b.ariaLabel = title;
          b.className = className;
          b.addEventListener("click", action);
          return b;
        };
        const [x, y, heading] = spotIn(this.saved.frame, spot);
        cell(String(i + 1));
        cell(name);
        cell(`${x.toFixed(1)}, ${y.toFixed(1)}, ${whole(heading)}`);
        const go = button("Go", "Put the robot here", "go quiet", () => this.go(spot));
        go.disabled = !this.still;
        const remove = button("×", "Remove this spot", "quiet", () => {
          this.saved.spots.splice(i, 1);
          this.changed();
        });
        cell(go, remove);
        return row;
      })
    );
  }
}
