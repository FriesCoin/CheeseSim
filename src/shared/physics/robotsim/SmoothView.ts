// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The simulation reports about 60 times a second, but not in step with the screen. Drawn as they come, some reports would be seen
 * twice and others never, and the robot would stutter however fast the computer is. So every picture shows a moment between two
 * reports, always as long ago (about one report).
 *
 * Pure, so `npm run test:extras` can check it. All times are in seconds.
 */

import type { RobotSimView } from "./RobotSim";
import { ReplayMoment, between } from "./RunRecorder";

/** This many reports say how evenly they come. */
const REMEMBER = 60;
/** This share of them has to be there before it is needed. The rest would only make everything late. */
const IN_TIME = 0.92;
/** Never more than this behind the newest report's own time. */
const MOST_BEHIND = 0.05;
/** A longer gap than this is a new robot, or a computer that was asleep. */
const GAP = 0.25;
/** How much faster or slower than real time it may run to get back in step: nobody sees that. */
const HURRY = 0.05;
const SLOW_DOWN = 0.12;
/** What moved less than this (m, rad) looks the same. */
const SAME = 3e-5;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

export default class SmoothView {
  private reports: RobotSimView[] = [];
  /** For each report: the page's clock minus the simulation's when it came, and when it was needed at the latest. */
  private came: number[] = [];
  private needed: number[] = [];
  /** The page's clock minus the time that is shown. */
  private behind: number | null = null;
  private lastNow = 0;
  private lastCame = 0;
  private shown: RobotSimView | null = null;

  /** A new report. `now` is the page's clock. */
  add(view: RobotSimView, now: number) {
    const last = this.reports[this.reports.length - 1];
    if (last !== undefined && (view.t <= last.t || view.t - last.t > GAP || now - this.lastCame > GAP)) this.clear();
    else if (last !== undefined) {
      this.needed.push(now - last.t);
      this.came.push(now - view.t);
      if (this.needed.length > REMEMBER) {
        this.needed.shift();
        this.came.shift();
      }
    }
    this.lastCame = now;
    this.reports.push(view);
    if (this.reports.length > 10) this.reports.shift();
  }

  private clear() {
    this.reports = [];
    this.came = [];
    this.needed = [];
    this.behind = null;
  }

  /** What to draw at this moment (null = there was no report yet). The same object as before if nothing moved. */
  at(now: number): RobotSimView | null {
    const next = this.moment(now);
    if (next === null || this.shown === null || !looksSame(this.shown, next)) this.shown = next;
    return this.shown;
  }

  private moment(now: number): RobotSimView | null {
    const { reports } = this;
    const newest = reports[reports.length - 1];
    if (newest === undefined || this.needed.length < 4) return newest ?? null;
    const passed = clamp(now - this.lastNow, 0, 0.1);
    this.lastNow = now;
    const sorted = [...this.needed].sort((a, b) => a - b);
    const wanted = Math.min(sorted[Math.floor((sorted.length - 1) * IN_TIME)], Math.min(...this.came) + MOST_BEHIND);
    if (this.behind === null) this.behind = wanted;
    else this.behind += clamp(wanted - this.behind, -HURRY * passed, SLOW_DOWN * passed);

    const t = now - this.behind;
    for (let i = reports.length - 1; i > 0; i--) {
      const [a, b] = [reports[i - 1], reports[i]];
      if (t >= b.t) return b;
      if (t >= a.t) return { ...b, ...between(a, b, (t - a.t) / (b.t - a.t)) };
    }
    return reports[0];
  }
}

/** Would a picture of the second look like one of the first? */
function looksSame(a: ReplayMoment, b: ReplayMoment): boolean {
  const near = (p: number[], q: number[]) => p.every((v, i) => Math.abs(v - q[i]) < SAME);
  const all = <T>(p: T[], q: T[], same: (x: T, y: T) => boolean) =>
    p.length === q.length && p.every((x, i) => same(x, q[i]));
  const placed = (x: { translation: number[]; quaternion: number[] }, y: typeof x) =>
    near(x.translation, y.translation) && near(x.quaternion, y.quaternion);
  return (
    near(a.pose, b.pose) &&
    all(a.pollen, b.pollen, near) &&
    all(a.held, b.held, near) &&
    all(a.nectarRed, b.nectarRed, near) &&
    all(a.nectarBlue, b.nectarBlue, near) &&
    all(a.hives, b.hives, placed) &&
    all(a.parts, b.parts, placed) &&
    all(a.others, b.others, (x, y) => near(x.pose, y.pose) && x.holding === y.holding && x.nectar === y.nectar)
  );
}
