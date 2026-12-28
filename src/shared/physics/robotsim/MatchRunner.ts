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
 * robot standing until the next one starts. If the autonomous never gets that far, there is no match.
 */

import { AUTO_SECONDS, TELEOP_SECONDS } from "../FieldScore";

/** From INIT to START: time for the autonomous' own setup code to finish. */
export const COUNTDOWN_SECONDS = 3;
/** Between AUTO and TELEOP (manual, section 10). */
export const TRANSITION_SECONDS = 8;

export type MatchStep = "off" | "init" | "countdown" | "auto" | "transition" | "teleop" | "over";

/** What the match does to the robot code: the Driver Station's three buttons. */
export type MatchOrders = {
  init(auto: boolean): void;
  start(auto: boolean): void;
  stop(): void;
};

export default class MatchRunner {
  private step: MatchStep = "off";
  private now = 0;
  private since = 0;

  constructor(private orders: MatchOrders) {}

  getStep(): MatchStep {
    return this.step;
  }

  /** A match is being played: nothing else may start or stop OpModes. */
  isOn(): boolean {
    return this.step !== "off" && this.step !== "over";
  }

  play() {
    this.go("init");
    this.orders.init(true);
  }

  /** Ends the match where it is. The OpMode is the caller's to stop. */
  cancel() {
    this.step = "off";
  }

  /** The robot code said what its OpMode is doing. */
  onOpMode(state: "init" | "running" | "stopped", auto: boolean) {
    if (!auto || (this.step !== "init" && this.step !== "countdown")) return;
    if (state === "stopped") this.cancel();
    else if (state === "init") this.go("countdown");
  }

  /** @param time Sim clock (s). It never goes back. */
  update(time: number) {
    this.now = time;
    if (this.secondsLeft() !== 0) return;
    switch (this.step) {
      case "countdown":
        this.go("auto");
        this.orders.start(true);
        break;
      case "auto":
        this.go("transition");
        this.orders.stop();
        this.orders.init(false);
        break;
      case "transition":
        this.go("teleop");
        this.orders.start(false);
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
      teleop: TELEOP_SECONDS,
      over: null
    }[this.step];
    return length === null ? null : Math.max(0, length - (this.now - this.since));
  }

  private go(step: MatchStep) {
    this.step = step;
    this.since = this.now;
  }
}
