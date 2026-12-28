// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Works out what the Drive Sim sounds like from what the robot is doing: how hard the drive motors work, how fast the
 * flywheel spins, and what just happened (a shot, a ball in the CELL, a HIVE tipping). `src/hub/simSound.ts` plays it.
 * Pure, so `npm run test:extras` can check it.
 */

import type { Alliance } from "../GamePresets";
import type { MatchStep } from "./MatchRunner";
import type { RobotSetup } from "./RobotSetup";
import type { RobotSimView } from "./RobotSim";

export type Cue = "shot" | "scored" | "gifted" | "missed" | "pickup" | "bump" | "tip" | "theirTip" | MatchCue;

/** The match clock's sounds, as at an event (manual section 9.11, Table 9-1). matchSounds.ts plays them. */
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

/** The sounds that go on: pitch in Hz, loudness 0 to 1. */
export type Drone = { pitch: number; level: number };
export type SoundFrame = { drive: Drone; flywheel: Drone; intake: Drone; skid: number; cues: Cue[] };

type Role = "drive" | "flywheel" | "intake";

/** Which sound each motor belongs to, by device name. */
export function motorRoles(setup: RobotSetup): Map<string, Role> {
  const roles = new Map<string, Role>();
  for (const m of setup.mechanisms) {
    const role = m.kind === "wheel" ? "drive" : m.kind === "flywheel" ? "flywheel" : "intake";
    for (const d of m.drives) roles.set(d.device, role);
  }
  return roles;
}

/** A hit has to be this hard to be heard (m/s lost in one view). */
const BUMP_MPS = 0.25;
/** Marks on the match clock, by how much is left (s): the drivers' call in the transition, and two in TELEOP. */
const PICK_UP = 6.2;
const LAST_MINUTE = 60;
const WHISTLE = 20;

export default class SoundCues {
  private last: RobotSimView | null = null;
  private step: MatchStep = "off";
  private left: number | null = null;
  private landed = new Set<number>();

  constructor(private me: Alliance) {}

  setAlliance(me: Alliance) {
    this.me = me;
  }

  /** @param match The match being played, if any: its step and the seconds left in it. */
  update(
    v: RobotSimView,
    roles: Map<string, Role>,
    match: { step: MatchStep; left: number | null } = { step: "off", left: null }
  ): SoundFrame {
    const cues: Cue[] = [...this.matchCues(match.step, match.left), ...this.fieldCues(v)];
    const total = { drive: [0, 0, 0], flywheel: [0, 0, 0], intake: [0, 0, 0] };
    for (const [name, [, amps, rpm]] of Object.entries(v.motors)) {
      const sum = total[roles.get(name) ?? "intake"];
      sum[0] += Math.abs(rpm);
      sum[1] += Math.abs(amps);
      sum[2]++;
    }
    const drone = (role: Role, fullRpm: number, low: number, high: number): Drone => {
      const [rpm, amps, n] = total[role];
      if (n === 0) return { pitch: low, level: 0 };
      const speed = Math.min(1.2, rpm / n / fullRpm);
      const load = Math.min(1, amps / n / 9);
      return { pitch: low + (high - low) * speed, level: Math.min(1, speed * 0.7 + (speed > 0.01 ? load * 0.4 : 0)) };
    };
    const speed = Math.hypot(v.speed[0], v.speed[1]);
    return {
      drive: drone("drive", 312, 70, 340),
      flywheel: drone("flywheel", 6000, 60, 620),
      intake: drone("intake", 1150, 90, 260),
      skid: v.slipping ? Math.min(1, 0.35 + speed / 2) : 0,
      cues
    };
  }

  private matchCues(step: MatchStep, left: number | null): Cue[] {
    const cues: Cue[] = [];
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

  private fieldCues(v: RobotSimView): Cue[] {
    const last = this.last;
    this.last = v;
    // A new robot or a restocked field: nothing happened, it was set up
    if (last === null || v.t <= last.t || v.fired < last.fired) {
      this.landed = new Set(v.shots.filter((s) => s.result !== "air").map((s) => s.id));
      return [];
    }
    const cues: Cue[] = [];
    const mine = this.me === "red" ? 0 : 1;
    if (v.fired > last.fired) cues.push("shot");
    for (const shot of v.shots) {
      if (shot.result === "air" || this.landed.has(shot.id)) continue;
      this.landed.add(shot.id);
      cues.push(
        shot.result === this.me || shot.result === "flower"
          ? "scored"
          : shot.result === "floor" || shot.result === "out"
          ? "missed"
          : "gifted"
      );
    }
    if (v.holding + (v.fired - last.fired) > last.holding) cues.push("pickup");
    if (v.tips[mine] > last.tips[mine]) cues.push("tip");
    if (v.tips[1 - mine] > last.tips[1 - mine]) cues.push("theirTip");
    const lost = Math.hypot(last.speed[0], last.speed[1]) - Math.hypot(v.speed[0], v.speed[1]);
    if (v.touching && !last.touching && lost > BUMP_MPS) cues.push("bump");
    return cues;
  }
}
