// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Plays a whole match in the Drive Sim: an autonomous and a TeleOp, started and stopped on the match clock.
 *
 *  - INIT the autonomous, count down, START it, STOP it at 0:00.
 *  - The transition: INIT the TeleOp.
 *  - START the TeleOp, STOP it at 0:00.
 *
 * Once the match has started only the clock moves it on, as on a real field: an OpMode that ends early or crashes leaves the
 * robot standing until the next one starts. If the first OpMode never gets that far, there is no match.
 */

import { AUTO_SECONDS, TELEOP_SECONDS } from "../FieldScore";

/** From INIT to START: time for the autonomous' own setup code to finish. */
export const COUNTDOWN_SECONDS = 3;
/** Between AUTO and TELEOP (manual, section 10). */
export const TRANSITION_SECONDS = 8;

/** Where a match begins: the whole match, or practice from TELEOP or from its last minute on. */
export type MatchFrom = "auto" | "teleop" | "minute";
const MINUTE_SECONDS = 60;

export type MatchStep = "off" | "init" | "countdown" | "auto" | "transition" | "teleop" | "over";

/** What the match does to the robot code: the Driver Station's three buttons. */
export type MatchOrders = {
  init(auto: boolean): void;
  start(auto: boolean, seconds: number): void;
  stop(): void;
};

export default class MatchRunner {
  private step: MatchStep = "off";
  private now = 0;
  private since = 0;
  private from: MatchFrom = "auto";

  constructor(private orders: MatchOrders) {}

  getStep(): MatchStep {
    return this.step;
  }

  /** A match is being played: nothing else may start or stop OpModes. */
  isOn(): boolean {
    return this.step !== "off" && this.step !== "over";
  }

  play(from: MatchFrom = "auto") {
    this.from = from;
    this.go("init");
    this.orders.init(from === "auto");
  }

  /** It began after AUTO: no whole match. */
  isPractice(): boolean {
    return this.from !== "auto";
  }

  private teleopSeconds(): number {
    return this.from === "minute" ? MINUTE_SECONDS : TELEOP_SECONDS;
  }

  /** Ends the match where it is. The OpMode is the caller's to stop. */
  cancel() {
    this.step = "off";
  }

  /** The robot code said what its OpMode is doing. */
  onOpMode(state: "init" | "running" | "stopped", auto: boolean) {
    if (auto !== (this.from === "auto") || (this.step !== "init" && this.step !== "countdown")) return;
    if (state === "stopped") this.cancel();
    else if (state === "init") this.go("countdown");
  }

  /** @param time Sim clock (s). It never goes back. */
  update(time: number) {
    this.now = time;
    if (this.secondsLeft() !== 0) return;
    switch (this.step) {
      case "countdown":
        if (this.from === "auto") {
          this.go("auto");
          this.orders.start(true, AUTO_SECONDS);
        } else this.startTeleop();
        break;
      case "auto":
        this.go("transition");
        this.orders.stop();
        this.orders.init(false);
        break;
      case "transition":
        this.startTeleop();
        break;
      case "teleop":
        this.go("over");
        this.orders.stop();
        break;
    }
  }

  /** What is left of this step (null = it isn't on the clock). */
  secondsLeft(): number | null {
    const length = {
      off: null,
      init: null,
      countdown: COUNTDOWN_SECONDS,
      auto: AUTO_SECONDS,
      transition: TRANSITION_SECONDS,
      teleop: this.teleopSeconds(),
      over: null
    }[this.step];
    return length === null ? null : Math.max(0, length - (this.now - this.since));
  }

  private startTeleop() {
    this.go("teleop");
    this.orders.start(false, this.teleopSeconds());
  }

  private go(step: MatchStep) {
    this.step = step;
    this.since = this.now;
  }
}
