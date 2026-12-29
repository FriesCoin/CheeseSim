// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Says when the match clock sounds, and with what (manual section 9.11, Table 9-1). `src/hub/sounds.ts` plays it. */

import type { MatchStep } from "./MatchRunner";

export const MATCH_CUES = [
  "three",
  "two",
  "one",
  "charge",
  "autoEnd",
  "pickUp",
  "teleop",
  "lastMinute",
  "whistle",
  "matchEnd",
  "stopped"
] as const;
export type MatchCue = (typeof MATCH_CUES)[number];

/** Marks on the match clock, by how much is left (s): the drivers' call in the transition, and two in TELEOP. */
const PICK_UP = 6;
const LAST_MINUTE = 60;
const WHISTLE = 20;

export default class MatchCues {
  private step: MatchStep = "off";
  private left: number | null = null;

  /** @param left Seconds left in this step. */
  update(step: MatchStep, left: number | null): MatchCue[] {
    const cues: MatchCue[] = [];
    const before = this.step;
    const beforeLeft = this.left;
    this.step = step;
    this.left = left;
    if (step !== before) {
      if (step === "countdown") cues.push("three");
      else if (step === "auto") cues.push("charge");
      else if (step === "transition") cues.push("autoEnd");
      else if (step === "teleop") cues.push("teleop");
      else if (step === "over") cues.push("matchEnd");
      else if (step === "off" && ["countdown", "auto", "transition", "teleop"].includes(before)) cues.push("stopped");
    }
    if (left !== null && beforeLeft !== null && step === before) {
      const passed = (mark: number) => beforeLeft > mark && left <= mark;
      if (step === "transition" && passed(PICK_UP)) cues.push("pickUp");
      if (step === "countdown" || step === "transition") {
        if (passed(3) && step === "transition") cues.push("three");
        if (passed(2)) cues.push("two");
        if (passed(1)) cues.push("one");
      }
      if (step === "teleop" && passed(LAST_MINUTE)) cues.push("lastMinute");
      if (step === "teleop" && passed(WHISTLE)) cues.push("whistle");
    }
    return cues;
  }
}
