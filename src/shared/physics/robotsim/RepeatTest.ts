// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Runs one autonomous again and again, each time a little differently, as at an event: the robot is never put down in quite
 * the same spot and the battery is never quite as full. How often it still works is what counts in a match.
 *
 * Pure (npm run test:match): it is told what the robot and the score do, and gives the Driver Station's orders.
 */

import { AUTO_SECONDS, LiveScore, totalPoints } from "../FieldScore";
import type { StartPose } from "./messages";

/** What a drive team gets the robot placed within: along the wall and off it (m), turned (deg). */
const ALONG = 0.0254;
const OFF_WALL = 0.008;
const TURNED = 1.5;
/** How much of the battery is already used at the start of a run (0 = just charged). */
const MOST_USED = 0.35;
/** From INIT to START (s), and the longest the balls and HIVEs get to come to rest after STOP. */
const READY = 1.5;
const SETTLE = 5;

export type RepeatRun = {
  points: number;
  tips: number;
  /** LEAVE and PARK points. */
  leavePark: number;
  scored: number;
  fired: number;
  /** Seconds until the OpMode ended by itself (null = it was stopped at 0:00). */
  ended: number | null;
  /** The error that ended it. */
  error: string | null;
};

export type RepeatOrders = {
  /** Restocks the field and puts the robot down. `used` = share of the battery that is gone. */
  place(start: StartPose, used: number): void;
  init(): void;
  start(): void;
  stop(): void;
};

type Step = "off" | "init" | "ready" | "run" | "settle";

export default class RepeatTest {
  private step: Step = "off";
  private since = 0;
  private now = 0;
  private count = 0;
  private runs: RepeatRun[] = [];
  private ended: number | null = null;
  private error: string | null = null;
  private quiet = 0;

  constructor(
    private orders: RepeatOrders,
    private roll: () => number = Math.random
  ) {}

  isOn(): boolean {
    return this.step !== "off";
  }

  getRuns(): RepeatRun[] {
    return this.runs;
  }

  getCount(): number {
    return this.count;
  }

  begin(count: number, start: StartPose) {
    this.count = count;
    this.runs = [];
    this.start = start;
    this.next();
  }

  private start: StartPose = { x: 0, y: 0, headingDeg: 0 };

  /** Ends the test. What it found so far stays. */
  cancel() {
    this.step = "off";
  }

  /** The robot code said what its OpMode is doing. */
  onOpMode(state: "init" | "running" | "stopped", error: string | null = null) {
    if (state === "init" && this.step === "init") this.go("ready");
    if (state !== "stopped") return;
    if (this.step === "init" || this.step === "ready" || this.step === "run") {
      this.error = error;
      this.ended = this.step === "run" ? this.now - this.since : 0;
      this.go("settle");
    }
  }

  /**
   * @param time Sim clock (s). It never goes back.
   * @param resting Nothing moves any more: robot, HIVEs and balls in the air.
   */
  update(time: number, score: LiveScore | null, shots: { scored: number; fired: number }, resting: boolean) {
    this.now = time;
    const passed = time - this.since;
    if (this.step === "ready" && passed >= READY) {
      this.go("run");
      this.orders.start();
    } else if (this.step === "run" && passed >= AUTO_SECONDS) {
      this.go("settle");
      this.orders.stop();
    } else if (this.step === "settle") {
      if (!resting) this.quiet = time;
      if (time - this.quiet < 0.5 && passed < SETTLE) return;
      this.runs = [...this.runs, this.result(score, shots)];
      if (this.runs.length >= this.count) this.step = "off";
      else this.next();
    }
  }

  private result(score: LiveScore | null, { scored, fired }: { scored: number; fired: number }): RepeatRun {
    const side = score === null ? null : score[score.me];
    return {
      points: side === null ? 0 : totalPoints(side.made),
      tips: side?.tips ?? 0,
      leavePark: side?.made.leavePark ?? 0,
      scored,
      fired,
      ended: this.ended,
      error: this.error
    };
  }

  private next() {
    this.ended = null;
    this.error = null;
    this.go("init");
    const off = () => 2 * this.roll() - 1;
    const h = (this.start.headingDeg * Math.PI) / 180;
    // Ahead of the spot is off the wall; the robot can only be put down on this side of it
    const ahead = this.runs.length === 0 ? 0 : this.roll() * OFF_WALL;
    const side = this.runs.length === 0 ? 0 : off() * ALONG;
    const turn = this.runs.length === 0 ? 0 : off() * TURNED;
    this.orders.place(
      {
        x: this.start.x + ahead * Math.cos(h) - side * Math.sin(h),
        y: this.start.y + ahead * Math.sin(h) + side * Math.cos(h),
        headingDeg: this.start.headingDeg + turn
      },
      this.runs.length === 0 ? 0 : this.roll() * MOST_USED
    );
    this.orders.init();
  }

  private go(step: Step) {
    this.step = step;
    this.since = this.now;
    this.quiet = this.now;
  }
}

export type RepeatSummary = { average: number; least: number; most: number; steady: number; words: string };

/** What the runs say together, in the drive team's words (null = none yet). */
export function summarize(runs: RepeatRun[]): RepeatSummary | null {
  if (runs.length === 0) return null;
  const points = runs.map((r) => r.points);
  const most = Math.max(...points);
  const least = Math.min(...points);
  const average = points.reduce((a, b) => a + b, 0) / runs.length;
  const steady = points.filter((p) => p === most).length;
  const n = runs.length;
  const failed = runs.filter((r) => r.error !== null).length;
  let words: string;
  if (failed > 0) words = failed + " of " + n + " runs ended with an error in your code.";
  else if (n < 3) words = "";
  else if (steady === n) words = "The same " + most + " points every time. You can count on this one.";
  else if (steady >= n * 0.8)
    words = steady + " of " + n + " runs got the full " + most + " points. Look at what the others missed.";
  else {
    const spread = most - least;
    const cause = (label: string, of: (r: RepeatRun) => number) => {
      const values = runs.map(of);
      return Math.max(...values) !== Math.min(...values) ? label : null;
    };
    const what = [cause("HIVE TIPs", (r) => r.tips), cause("LEAVE or PARK", (r) => r.leavePark)].filter(
      (s): s is string => s !== null
    );
    words =
      "Only " +
      steady +
      " of " +
      n +
      " runs got the full " +
      most +
      " points; the worst lost " +
      spread +
      ". What changes from run to run: " +
      (what.join(" and ") || "small things") +
      ".";
  }
  return { average, least, most, steady, words };
}
