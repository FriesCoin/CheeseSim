// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The Drive Sim's score: the match your OpModes play on the simulated field.
 *
 *  - START begins a match at 0 points. A TeleOp started after an autonomous carries on from its points instead, as on a
 *    real field.
 *  - STOP holds the clock. LEAVE and PARK are judged once an autonomous is over and the robot stands still.
 *  - When TELEOP's two minutes are up the final PARK is judged at once, and what lies on the field when it has come to rest (manual,
 *    section 10.5): a ball that is in the air by then can still score, and tip a HIVE.
 *  - Restocking the field starts over, with the clock too if an OpMode is running.
 */

import { TEAM } from "../../team";
import {
  AUTO_SECONDS,
  AllianceBalls,
  ENDGAME_SECONDS,
  LiveScore,
  NO_POINTS,
  POINTS,
  ScoreSide,
  TELEOP_SECONDS,
  ballPoints
} from "../FieldScore";
import type { Alliance } from "../GamePresets";
import type { MatchEnd } from "./RunStats";

/** The field at one moment. */
export type FieldMoment = {
  /** Sim clock (s). It never goes back. */
  time: number;
  /** Your alliance. */
  me: Alliance;
  /** HIVE TIPs since the field was restocked. */
  tips: Record<Alliance, number>;
  balls: Record<Alliance, AllianceBalls>;
  /** Your robot: clear of the wall (LEAVE), in its LOADING ZONE (PARK), and standing still. */
  offWall: boolean;
  parked: boolean;
  still: boolean;
  /** Balls are in the air or rolling. */
  moving?: boolean;
  /** The other robots on the field: their LEAVE and PARK count for their alliance too. */
  others?: { name: string; alliance: Alliance; offWall: boolean; parked: boolean }[];
};

/** Balls get this long to come to rest after 0:00 (s), and this long if your OpMode runs on: it could still score with them. */
const LONGEST_REST = 8;
const RUNS_ON = 0.5;

export default class RunScore {
  private now: FieldMoment | null = null;
  private period: LiveScore["period"] = "PRE-MATCH";
  /** The OpMode is an autonomous one, and it is running. */
  private auto = false;
  private running = false;
  private startedAt = 0;
  private seconds = TELEOP_SECONDS;
  private stoppedAt = 0;
  /** The TIP counters when this match began. */
  private tipsBefore: Record<Alliance, number> = { red: 0, blue: 0 };
  /** The autonomous' LEAVE and PARK points, once judged. */
  private autoPoints: Record<Alliance, number> | null = null;
  private final: Record<Alliance, ScoreSide> | null = null;
  /** Your robot when AUTO ended (null = this match had none), and when the match did. */
  private autoEnd: { left: boolean; parked: boolean } | null = null;
  private end: MatchEnd | null = null;
  /** PARK at 0:00: its points, and whether your robot was in its zone. */
  private lastPark: { red: number; blue: number; parked: boolean } | null = null;

  /** INIT was pressed. */
  init(auto: boolean) {
    this.running = false;
    const carriesOn = !auto && (this.period === "AUTONOMOUS" || this.period === "TRANSITION");
    if (carriesOn) {
      if (this.autoPoints === null) this.judgeAuto();
      this.period = "TRANSITION";
    } else this.newMatch();
    this.auto = auto;
  }

  /** @param seconds How long this OpMode has (usually all of its period). */
  start(auto: boolean, seconds = auto ? AUTO_SECONDS : TELEOP_SECONDS) {
    if (this.period !== "TRANSITION") this.newMatch();
    this.auto = auto;
    this.running = true;
    this.seconds = seconds;
    this.play();
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.stoppedAt = this.now?.time ?? 0;
  }

  /** The field was restocked, or this is a new robot on a new field. */
  newMatch() {
    this.period = "PRE-MATCH";
    this.autoPoints = null;
    this.final = null;
    this.autoEnd = null;
    this.end = null;
    this.lastPark = null;
    this.tipsBefore = { ...(this.now?.tips ?? { red: 0, blue: 0 }) };
    if (this.running) this.play();
  }

  update(now: FieldMoment) {
    this.now = now;
    // The field's own counters start over when it is restocked
    for (const alliance of ["red", "blue"] as const) {
      this.tipsBefore[alliance] = Math.min(this.tipsBefore[alliance], now.tips[alliance]);
    }
    const timeUp = this.secondsLeft() === 0;
    if (this.period === "AUTONOMOUS" && this.autoPoints === null && (timeUp || (!this.running && now.still))) {
      this.judgeAuto();
    }
    if (this.period !== "TELEOP" || !timeUp) return;
    this.lastPark ??= { red: this.parkPoints("red"), blue: this.parkPoints("blue"), parked: now.parked };
    const waited = now.time - this.startedAt - this.seconds;
    const waits = waited < (this.running ? RUNS_ON : LONGEST_REST);
    const { red, blue } = now.balls;
    // A HIVE that is heavy enough takes a moment to begin to swing
    if (waits && (now.moving === true || red.toTip === 0 || blue.toTip === 0)) return;
    if (!red.swinging && !blue.swinging) this.finish();
  }

  /**
   * What the scoreboard shows, or null before the field has been seen.
   * @param nextAuto Whether the OpMode chosen for the next INIT is an autonomous one (null = none chosen, or a full match).
   * @param countdown Seconds until the match clock starts the next OpMode (null = you press START yourself).
   */
  toLiveScore(nextAuto: boolean | null, countdown: number | null = null): LiveScore | null {
    if (this.now === null) return null;
    const { me } = this.now;
    const waiting = nextAuto === null ? AUTO_SECONDS + TELEOP_SECONDS : nextAuto ? AUTO_SECONDS : TELEOP_SECONDS;
    const clock =
      this.period === "PRE-MATCH"
        ? countdown ?? waiting
        : this.period === "TRANSITION"
        ? countdown ?? TELEOP_SECONDS
        : this.secondsLeft();
    return { me, period: this.period, clock, red: this.side("red"), blue: this.side("blue") };
  }

  /** What your robot had when the match ended (null = it hasn't). */
  matchEnd(): MatchEnd | null {
    return this.end;
  }

  private play() {
    this.period = this.auto ? "AUTONOMOUS" : "TELEOP";
    this.startedAt = this.now?.time ?? 0;
  }

  private secondsLeft(): number {
    const until = this.running ? this.now?.time ?? 0 : this.stoppedAt;
    return Math.max(0, this.seconds - (until - this.startedAt));
  }

  private judgeAuto() {
    const both = (alliance: Alliance) => this.leavePoints(alliance) + this.parkPoints(alliance);
    this.autoPoints = { red: both("red"), blue: both("blue") };
    if (this.now !== null) this.autoEnd = { left: this.now.offWall, parked: this.now.parked };
  }

  /** An alliance's robots, yours first. */
  private robots(alliance: Alliance) {
    if (this.now === null) return [];
    const { me, offWall, parked, others = [] } = this.now;
    return [{ name: TEAM.number, alliance: me, offWall, parked }, ...others].filter((r) => r.alliance === alliance);
  }

  private leavePoints(alliance: Alliance): number {
    return this.robots(alliance).filter((r) => r.offWall).length * POINTS.leave;
  }

  private parkPoints(alliance: Alliance): number {
    return this.robots(alliance).filter((r) => r.parked).length * POINTS.park;
  }

  /** TELEOP is over: everything on the field counts. */
  private finish() {
    const settle = (alliance: Alliance): ScoreSide => {
      const side = this.side(alliance);
      const { made, pending } = side;
      return {
        ...side,
        made: {
          ...made,
          leavePark: made.leavePark + pending.leavePark,
          hive: made.hive + pending.hive,
          flower: made.flower + pending.flower,
          garden: made.garden + pending.garden
        },
        pending: { ...NO_POINTS }
      };
    };
    if (this.now !== null) {
      const { me, balls } = this.now;
      this.end = {
        left: this.autoEnd?.left ?? true,
        autoParked: this.autoEnd?.parked ?? true,
        parked: this.lastPark?.parked ?? this.now.parked,
        cellPoints: ballPoints(balls[me]).hive,
        toTip: balls[me].toTip
      };
    }
    this.final = { red: settle("red"), blue: settle("blue") };
    this.period = "FINAL";
  }

  private side(alliance: Alliance): ScoreSide {
    if (this.final !== null) return this.final[alliance];
    const { balls, tips } = this.now!;
    let pendingPark = 0;
    if (this.period === "AUTONOMOUS" && this.autoPoints === null) {
      pendingPark = this.leavePoints(alliance) + this.parkPoints(alliance);
    } else if (this.period === "TELEOP" && this.secondsLeft() <= ENDGAME_SECONDS) {
      pendingPark = this.lastPark?.[alliance] ?? this.parkPoints(alliance);
    }
    const made = tips[alliance] - this.tipsBefore[alliance];
    return {
      made: { ...NO_POINTS, leavePark: this.autoPoints?.[alliance] ?? 0, hive: made * POINTS.tip },
      pending: { ...ballPoints(balls[alliance]), leavePark: pendingPark },
      tips: made,
      toTip: balls[alliance].toTip,
      names: this.robots(alliance).map((r) => r.name)
    };
  }
}
