// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Watches a Drive Sim match for things a referee would point out, so a team finds them here and not at an event: a start
 * spot that isn't legal, an INIT that moves a servo between AUTO and TELEOP, a fifth POLLEN in the robot.
 *
 * It only makes notes. It never changes the score: most of these are a warning first, and what happens after that is a
 * referee's call. Rules from the BIOBUZZ manual, sections 11.3 and 11.4, in our own words. Pure (npm run test:sim).
 */

import type { LiveScore } from "../FieldScore";
import { TELEOP_SECONDS, inLoadingZone, touchingWall } from "../FieldScore";
import { Alliance, BIOBUZZ } from "../GamePresets";
import { IN } from "../RobotConstants";
import { FieldNow, robotCornersAt } from "./fieldNow";
import type { Mechanism, RobotSetup } from "./RobotSetup";
import type { RobotSimView } from "./RobotSim";

export type RuleNote = {
  /** One note per kind of problem: it is updated when the same thing happens again. */
  id: string;
  rule: string;
  /** "info" = no penalty, "warning" = a VERBAL WARNING first, "foul" = likely a MAJOR FOUL (20 points to the other side). */
  level: "info" | "warning" | "foul";
  text: string;
  /** Sim clock when it last happened (s), and how often it did. */
  time: number;
  count: number;
};

/** The most SCORING ELEMENTS a robot may CONTROL (G407). */
const MOST_HELD = 4;
/** Longer than this isn't MOMENTARY any more (s). */
const MOMENTARY = 3;
/** Coasting to a stop isn't movement under power: this long after a period ends, it is (s). */
const COASTING = 0.6;
/** Hitting the HIVE frame faster than this is ramming it (m/s). */
const RAMMING = 0.9;
/** A PIN: longer than this (s) without the other robot getting this far away (m, 2 ft). */
const PIN_ENDS = 3;
const PIN_AWAY = 0.61;
/** NECTAR may go into FLOWERs once this much of TELEOP is left (s). */
const NECTAR_OPEN = 60;
/** What counts as moving: a mechanism's travel (deg or in), and a turning wheel (RPM). */
const MOVED = 2;
const TURNING = 15;

export default class Referee {
  private notes = new Map<string, RuleNote>();
  private period: LiveScore["period"] = "PRE-MATCH";
  private since = 0;
  private last: RobotSimView | null = null;
  private held: { since: number; noted: boolean } | null = null;
  private times = 0;
  /** Where the mechanisms were when the robot had to be still. */
  private still: RobotSimView["mech"] | null = null;
  private speedBefore = 0;
  private pin: { name: string; x: number; y: number; held: number; last: number } | null = null;
  /** Shots already noted for G410. */
  private early = new Set<number>();
  /** The robot a moment ago (at least 0.1 s): what it did before START, not what its code does right after. */
  private before: { time: number; v: RobotSimView }[] = [];

  constructor(private setup: RobotSetup) {}

  /** Everything noted in this match, the serious ones first. */
  getNotes(): RuleNote[] {
    const order = { foul: 0, warning: 1, info: 2 };
    return [...this.notes.values()].sort((a, b) => order[a.level] - order[b.level] || a.time - b.time);
  }

  /** The newest note, if it is no older than `seconds`. */
  latest(now: number, seconds = 6): RuleNote | null {
    let newest: RuleNote | null = null;
    for (const note of this.notes.values()) if (newest === null || note.time >= newest.time) newest = note;
    return newest !== null && now - newest.time <= seconds ? newest : null;
  }

  /** The field was restocked: a new match. */
  newMatch() {
    this.notes.clear();
    this.period = "PRE-MATCH";
    this.held = null;
    this.times = 0;
    this.still = null;
    this.pin = null;
    this.early.clear();
  }

  /**
   * @param time Sim clock (s). It never goes back.
   * @param touched Somebody moved a stick or pressed a button.
   * @param left Seconds left in the period.
   */
  update(
    time: number,
    period: LiveScore["period"],
    field: FieldNow,
    v: RobotSimView,
    touched: boolean,
    left = TELEOP_SECONDS
  ) {
    if (period !== this.period) {
      if (period === "AUTONOMOUS" && this.period === "PRE-MATCH")
        this.checkStart(time, field, this.before.find((b) => time - b.time >= 0.1)?.v ?? v);
      this.period = period;
      this.since = time;
      this.still = null;
    }
    if (period === "AUTONOMOUS") this.checkAuto(time, field, v, touched);
    if (period === "TRANSITION" || period === "FINAL") this.checkStill(time, period, v);
    if (period === "AUTONOMOUS" || period === "TELEOP") {
      this.checkHeld(time, field.me, v);
      this.checkFrame(time, field, v);
      this.checkFlowers(time, period, left, v);
      this.checkContact(time, period, field, v);
      if (this.last !== null && v.lost > this.last.lost)
        this.add(
          time,
          "out",
          "G405",
          "info",
          "A POLLEN left the field. That is no foul on a shot, only if it is on purpose."
        );
    }
    if (this.before.length === 0 || time - this.before[0].time >= 0.1)
      this.before = [{ time, v }, ...this.before.slice(0, 1)];
    this.speedBefore = Math.hypot(v.speed[0], v.speed[1]);
    this.last = v;
  }

  /** G402 and G421: what your robot does to an opponent. */
  private checkContact(time: number, period: LiveScore["period"], { me }: FieldNow, v: RobotSimView) {
    const them = v.others.find((o) => o.name === v.against && o.alliance !== me);
    // Drawing frame: x across the field is the pose's second number
    if (them !== undefined && period === "AUTONOMOUS" && them.pose[1] * (me === "red" ? 1 : -1) > 0) {
      if (!this.notes.has("touched"))
        this.add(time, "touched", "G402", "foul", "The robot touched " + them.name + " on its own side in AUTO.");
      return;
    }
    if (period !== "TELEOP") return;
    if (them === undefined) {
      if (this.pin !== null && time - this.pin.last > PIN_ENDS) this.pin = null;
      return;
    }
    const [x, y] = them.pose;
    // A pin is over once either robot has got 2 ft away from where it began
    if (this.pin === null || this.pin.name !== them.name || Math.hypot(x - this.pin.x, y - this.pin.y) > PIN_AWAY)
      this.pin = { name: them.name, x, y, held: 0, last: time };
    this.pin.held += Math.min(0.1, time - this.pin.last);
    this.pin.last = time;
    if (this.pin.held < PIN_ENDS) return;
    this.pin.held = 0;
    this.add(
      time,
      "pin",
      "G421",
      "foul",
      "The robot kept " + them.name + " pinned for more than 3 s. That is a MAJOR FOUL, and another one every 3 s."
    );
  }

  private add(time: number, id: string, rule: string, level: RuleNote["level"], text: string) {
    const before = this.notes.get(id);
    this.notes.set(id, { id, rule, level, text, time, count: (before?.count ?? 0) + 1 });
  }

  /** G304: where and how a robot may start. */
  private checkStart(time: number, field: FieldNow, v: RobotSimView) {
    const { robot, frame, me } = field;
    const side = me === "red" ? -1 : 1;
    if (!touchingWall(robot, frame))
      this.add(time, "start-wall", "G304", "warning", "The robot has to start touching the perimeter wall.");
    if (robotCornersAt(robot, frame).some(([x]) => x * side < -0.01))
      this.add(
        time,
        "start-side",
        "G304",
        "warning",
        "The robot has to start completely on its own side of the field."
      );
    if (inLoadingZone(robot, frame, me))
      this.add(time, "start-zone", "G304", "warning", "The robot can't start in the LOADING ZONE.");
    if (this.setup.balls.enabled && v.holding !== MOST_HELD)
      this.add(
        time,
        "start-balls",
        "G304",
        "warning",
        "The robot starts with " + v.holding + " POLLEN. It has to be touching exactly " + MOST_HELD + "."
      );
    const moving = this.moving(v, null);
    if (moving.length > 0)
      this.add(time, "start-still", "G304", "warning", "Still moving after INIT: " + moving.join(", ") + ".");
  }

  /** G401 and G402: hands off, and leave the other alliance's side alone. */
  private checkAuto(time: number, { robot, frame, me }: FieldNow, v: RobotSimView, touched: boolean) {
    if (touched && time - this.since > 1 && !this.notes.has("hands"))
      this.add(time, "hands", "G401", "warning", "A controller was used in AUTO. Hands off until TELEOP starts.");
    const middle = robot.x + frame.ahead * Math.cos(robot.heading);
    if (middle * (me === "red" ? 1 : -1) <= 0) return;
    if (!this.notes.has("crossed"))
      this.add(
        time,
        "crossed",
        "G402",
        "warning",
        "The robot crossed to the other alliance's side in AUTO. Touching their robot or POLLEN there is a MAJOR FOUL."
      );
    if (this.last !== null && v.holding + v.fired > this.last.holding + this.last.fired)
      this.add(time, "stole", "G402", "foul", "The robot took POLLEN on the other alliance's side in AUTO.");
  }

  /** G403 and G404: nothing moves under power between AUTO and TELEOP, or after the end. */
  private checkStill(time: number, period: "TRANSITION" | "FINAL", v: RobotSimView) {
    if (time - this.since < COASTING) return;
    this.still ??= v.mech;
    const moving = this.moving(v, this.still);
    if (moving.length === 0) return;
    const id = period === "TRANSITION" ? "transition" : "after";
    const names = moving.join(", ");
    if (this.notes.has(id)) return;
    if (period === "TRANSITION")
      this.add(
        time,
        id,
        "G403",
        "warning",
        "Moved under power between AUTO and TELEOP: " + names + ". Wait for START before your code moves anything."
      );
    else this.add(time, id, "G404", "warning", "Still moving under power after the match: " + names + ".");
  }

  /** G407: at most 4 at once. G408: never the other alliance's NECTAR. */
  private checkHeld(time: number, me: Alliance, v: RobotSimView) {
    const theirs = me === "red" ? 1 : 0;
    if (v.nectarHeld[theirs] > (this.last?.nectarHeld[theirs] ?? 0))
      this.add(time, "theirs", "G408", "warning", "The robot took the other alliance's NECTAR.");
    if (v.holding <= MOST_HELD) {
      this.held = null;
      return;
    }
    if (this.held === null) {
      this.held = { since: time, noted: false };
      this.times++;
      this.add(
        time,
        "held",
        "G407",
        this.times >= 3 || v.holding > MOST_HELD + 1 ? "foul" : "warning",
        "The robot held " + v.holding + " balls. The most allowed is " + MOST_HELD + "."
      );
    } else if (!this.held.noted && time - this.held.since > MOMENTARY) {
      this.held.noted = true;
      const note = this.notes.get("held")!;
      note.level = "foul";
      note.time = time;
      note.text =
        "The robot held " +
        v.holding +
        " balls for more than " +
        MOMENTARY +
        " s. The most allowed is " +
        MOST_HELD +
        ".";
    }
  }

  /** G410: no NECTAR in a FLOWER before the last minute. */
  private checkFlowers(time: number, period: LiveScore["period"], left: number, v: RobotSimView) {
    if (period === "TELEOP" && left <= NECTAR_OPEN) return;
    const early = v.shots.filter((s) => s.result === "flower" && s.nectar !== undefined && !this.early.has(s.id));
    for (const { id } of early) {
      this.early.add(id);
      this.add(
        time,
        "early",
        "G410",
        "foul",
        "NECTAR went into a FLOWER before the last minute. That is a MAJOR FOUL for each one."
      );
    }
  }

  /** G417: the HIVE frame isn't a bumper. */
  private checkFrame(time: number, { robot, frame }: FieldNow, v: RobotSimView) {
    if (!v.touching || this.last?.touching !== false || this.speedBefore < RAMMING) return;
    const reach = 3 * IN;
    const corners = robotCornersAt(robot, frame);
    const near = BIOBUZZ.obstacles.some((box) => {
      if (!box.id.startsWith("frame-bar")) return false;
      const xs = corners.map((p) => p[0]);
      const ys = corners.map((p) => p[1]);
      return (
        Math.min(...xs) < box.maxX + reach &&
        Math.max(...xs) > box.minX - reach &&
        Math.min(...ys) < box.maxY + reach &&
        Math.max(...ys) > box.minY - reach
      );
    });
    if (!near) return;
    const before = this.notes.get("ram")?.count ?? 0;
    this.add(
      time,
      "ram",
      "G417",
      before >= 2 ? "foul" : "warning",
      "The robot hit the HIVE frame at " +
        this.speedBefore.toFixed(1) +
        " m/s. Doing it hard or often counts as ramming."
    );
  }

  /** Names of what moves under power: further than a little since `from`, or turning. */
  private moving(v: RobotSimView, from: RobotSimView["mech"] | null): string[] {
    const powered = (m: Mechanism) =>
      m.drives.some((d) => Math.abs(v.motors[d.device]?.[0] ?? 0) > 0.02 || (v.servos[d.device] ?? -1) > 0);
    return this.setup.mechanisms
      .filter((m) => {
        const now = v.mech[m.id];
        if (now === undefined || !powered(m)) return false;
        // Anything without stops turns: its speed is in RPM
        if (m.min === null && m.max === null) return Math.abs(now[1]) > TURNING;
        const travel = m.kind === "slide" ? 0.25 : MOVED;
        if (from === null) return Math.abs(now[1]) > travel * 5;
        return Math.abs(now[0] - (from[m.id]?.[0] ?? now[0])) > travel;
      })
      .map((m) => m.name);
  }
}
