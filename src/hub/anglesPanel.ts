// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** The Angles page: where every moving part is right now, how fast it moves, and what its motors and servos are told. */

import { launchAngle } from "../shared/physics/robotsim/hoodAngles";
import { Mechanism, MECHANISM_KINDS, RobotSetup } from "../shared/physics/robotsim/RobotSetup";
import type { RobotSimView } from "../shared/physics/robotsim/RobotSim";
import { servoPosition } from "../shared/physics/robotsim/ShotFinder";

type Now = Pick<RobotSimView, "mech" | "motors" | "servos">;
type Row = Record<"angle" | "speed" | "drives", HTMLElement> & Record<"dot" | "shot", HTMLElement | null>;

/** Never "-0.0". */
const fixed = (v: number, digits: number) => (Math.abs(v) < 0.5 / 10 ** digits ? 0 : v).toFixed(digits);

/** What the page says about one part (`share` = where it is between its hard stops, null = it has none; `shot` = for a hood). */
export function partNow(
  m: Mechanism,
  now: Now
): { angle: string; speed: string; share: number | null; shot: string | null; drives: string } {
  const [at, speed] = now.mech[m.id] ?? [0, 0];
  const slide = MECHANISM_KINDS[m.kind].unit === "in";
  // These turn all day: only where they are in this turn means something. Everything else shows its real angle, -25 as -25
  const spins = ["wheel", "flywheel", "roller"].includes(m.kind);
  const angle = spins ? at % 360 : at;
  // The robot gives the speed of what has no hard stops in RPM
  const perSecond = m.min === null && m.max === null && !slide ? speed * 6 : speed;
  return {
    angle: slide ? fixed(angle, 2) + " in" : fixed(angle, 1) + "°",
    speed: spins ? fixed(perSecond / 6, 0) + " RPM" : fixed(perSecond, slide ? 1 : 0) + (slide ? " in/s" : "°/s"),
    shot: m.kind === "hood" ? "The ball leaves at " + fixed(launchAngle(at), 1) + "°" : null,
    share:
      m.min === null || m.max === null || m.max <= m.min
        ? null
        : Math.max(0, Math.min(1, (at - m.min) / (m.max - m.min))),
    drives: m.drives
      .filter((d) => d.device !== "")
      .map(({ device }) => {
        const pulse = now.servos[device];
        if (pulse !== undefined) return device + " " + (pulse < 0 ? "off" : servoPosition(pulse).toFixed(3));
        const motor = now.motors[device];
        return device + (motor === undefined ? "" : " " + fixed(motor[0] * 100, 0) + "%");
      })
      .join(", ")
  };
}

export default class AnglesPanel {
  private built = "";
  private rows = new Map<string, Row>();

  constructor(private root: HTMLElement) {}

  update(setup: RobotSetup, now: Now | null) {
    const parts = setup.mechanisms;
    const key = JSON.stringify(parts.map((m) => [m.id, m.name, m.kind, m.min, m.max]));
    if (key !== this.built) {
      this.built = key;
      this.rows.clear();
      this.root.replaceChildren(...parts.map((m) => this.row(m)));
      if (parts.length === 0)
        this.root.textContent = "This robot has no moving parts yet. Add them on the Hardware page.";
    }
    if (now === null) return;
    const say = (element: HTMLElement, text: string) => {
      if (element.textContent !== text) element.textContent = text;
    };
    for (const m of parts) {
      const row = this.rows.get(m.id)!;
      const { angle, speed, share, shot, drives } = partNow(m, now);
      say(row.angle, angle);
      say(row.speed, speed);
      say(row.drives, drives);
      if (row.shot !== null) say(row.shot, shot ?? "");
      if (row.dot !== null && share !== null) row.dot.style.left = (share * 100).toFixed(1) + "%";
    }
  }

  private row(m: Mechanism): HTMLElement {
    const box = document.createElement("div");
    box.className = "angle";
    const add = (kind: string, text = "") => {
      const element = document.createElement("div");
      element.className = kind;
      element.textContent = text;
      box.appendChild(element);
      return element;
    };
    add("angle-name", m.name);
    const angle = add("angle-now", "–");
    const shot = m.kind === "hood" ? add("angle-shot") : null;
    let dot: HTMLElement | null = null;
    if (m.min !== null && m.max !== null) {
      const unit = MECHANISM_KINDS[m.kind].unit === "in" ? " in" : "°";
      const bar = add("angle-bar");
      dot = document.createElement("span");
      bar.appendChild(dot);
      add("angle-stop", m.min + unit);
      add("angle-stop", m.max + unit);
    }
    const drives = add("angle-drives");
    const speed = add("angle-speed");
    this.rows.set(m.id, { angle, speed, dot, shot, drives });
    return box;
  }
}
