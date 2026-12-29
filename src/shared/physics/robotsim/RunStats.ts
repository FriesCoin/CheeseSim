// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * What happened in a run: how far and fast the robot drove, where every shot was taken from and whether it went in, how the
 * battery held up, and what cost the most time. `findings` turns that into what to work on, and about how many points it could bring.
 *
 * It only watches (RobotSimView in, numbers out) and is pure, so `npm run test:extras` can check it.
 */

import { POINTS } from "../FieldScore";
import { Alliance, HIVE_SHAPE } from "../GamePresets";
import { GAME_PIECES } from "../RobotConstants";
import { TIP_GRAMS } from "../TeleopWorld";
import type { RobotSimView, ShotRecord } from "./RobotSim";

/** Slower than this (m/s and deg/s) counts as standing still. */
const STILL_MPS = 0.05;
const STILL_DEG = 5;
/** A gap longer than this between views is a pause, not driving (s). */
const MAX_GAP = 0.25;
/** Shots closer together than this are one volley (s). */
const VOLLEY_GAP = 2;
/** A motor drawing current without turning. */
const STALL_POWER = 0.25;
const STALL_RPM = 3;
const STALL_AMPS = 2;
/** What a POLLEN is worth that goes into your HIVE: its share of a TIP. */
const BALL_POINTS = POINTS.tip / Math.ceil(TIP_GRAMS / GAME_PIECES.pollen.massGrams);
/** "What if every trip for more balls was this much shorter" (s), and the shortest one that is asked about. */
const FASTER = 3;
const SHORT_TRIP = 8;

export type RunSummary = {
  /** Sim clock when it began (the shots' times are on that clock). */
  start: number;
  seconds: number;
  /** ...of these it could drive: not between AUTO and TELEOP, and not after the end. */
  active: number;
  /** m, m/s */
  distance: number;
  averageSpeed: number;
  topSpeed: number;
  /** Seconds spent standing still, with wheels slipping, against something solid, or in a brownout. */
  still: number;
  slipping: number;
  touching: number;
  brownout: number;
  shots: ShotRecord[];
  /** Shots that went into your own alliance's CELL, into the other alliance's, and missed. */
  made: number;
  gifted: number;
  missed: number;
  /** 0 to 1, or null before a shot has landed. */
  accuracy: number | null;
  /** Average seconds from the end of one volley to the start of the next (null = fewer than two), and from start to start. */
  cycle: number | null;
  trip: number | null;
  /** Balls per volley. */
  volley: number | null;
  tips: number;
  /** Seconds into the run of each of your TIPs. */
  tipTimes: number[];
  lowestVolts: number;
  peakAmps: number;
  /** Seconds each motor pushed without turning, worst first. */
  stalls: [name: string, seconds: number][];
  /** The robot's track, for a map: log frame x, y (m), thinned out. It starts a new piece where the robot was put down. */
  track: [number, number][][];
};

export default class RunStats {
  private start: number | null = null;
  private last: RobotSimView | null = null;
  private seconds = 0;
  private active = 0;
  private distance = 0;
  private topSpeed = 0;
  private still = 0;
  private slipping = 0;
  private touching = 0;
  private brownout = 0;
  private shots = new Map<number, ShotRecord>();
  /** Shots up to here were taken before this run. */
  private shotsBefore = 0;
  private tipTimes: number[] = [];
  private lowestVolts = Infinity;
  private peakAmps = 0;
  private stalls = new Map<string, number>();
  private track: [number, number][][] = [];

  constructor(private me: Alliance) {}

  /** Seconds watched so far. */
  getSeconds(): number {
    return this.seconds;
  }

  /** @param active The robot may drive now. */
  update(v: RobotSimView, active = true) {
    const last = this.last;
    this.last = v;
    this.lowestVolts = Math.min(this.lowestVolts, v.volts);
    this.peakAmps = Math.max(this.peakAmps, v.amps);
    if (this.start === null || last === null) {
      this.start = v.t;
      this.shotsBefore = v.shots.at(-1)?.id ?? 0;
      this.track.push([[v.pose[0], v.pose[1]]]);
      return;
    }
    for (const shot of v.shots) if (shot.id > this.shotsBefore) this.shots.set(shot.id, shot);
    const dt = v.t - last.t;
    if (dt <= 0 || dt > MAX_GAP) return;
    this.seconds += dt;
    if (active) this.active += dt;

    const speed = Math.hypot(v.speed[0], v.speed[1]);
    const step = Math.hypot(v.pose[0] - last.pose[0], v.pose[1] - last.pose[1]);
    // Being put back on the start spot isn't driving
    const drove = step < speed * dt * 3 + 0.05;
    if (drove) this.distance += step;
    this.topSpeed = Math.max(this.topSpeed, speed);
    if (active && speed < STILL_MPS && Math.abs(v.speed[2]) < STILL_DEG) this.still += dt;
    if (v.slipping) this.slipping += dt;
    if (active && v.touching) this.touching += dt;
    if (v.brownout) this.brownout += dt;
    for (const [name, [power, amps, rpm]] of Object.entries(v.motors)) {
      if (Math.abs(power) > STALL_POWER && Math.abs(rpm) < STALL_RPM && amps > STALL_AMPS)
        this.stalls.set(name, (this.stalls.get(name) ?? 0) + dt);
    }
    const mine = this.me === "red" ? 0 : 1;
    for (let i = last.tips[mine]; i < v.tips[mine]; i++) this.tipTimes.push(this.seconds);

    if (!drove) this.track.push([]);
    const piece = this.track[this.track.length - 1];
    const at = piece.at(-1);
    if (at === undefined || Math.hypot(v.pose[0] - at[0], v.pose[1] - at[1]) > 0.04) piece.push([v.pose[0], v.pose[1]]);
  }

  summary(): RunSummary {
    const shots = [...this.shots.values()].sort((a, b) => a.id - b.id);
    const other = this.me === "red" ? "blue" : "red";
    const count = (...results: ShotRecord["result"][]) => shots.filter((s) => results.includes(s.result)).length;
    const made = count(this.me, "flower");
    const gifted = count(other);
    const missed = count("floor", "out");
    const landed = made + gifted + missed;

    const volleys: ShotRecord[][] = [];
    for (const shot of shots) {
      const current = volleys[volleys.length - 1];
      if (current === undefined || shot.t - current[current.length - 1].t > VOLLEY_GAP) volleys.push([shot]);
      else current.push(shot);
    }
    const gaps = volleys.slice(1).map((v, i) => v[0].t - volleys[i][volleys[i].length - 1].t);
    const trips = volleys.slice(1).map((v, i) => v[0].t - volleys[i][0].t);
    const average = (values: number[]) =>
      values.length === 0 ? null : values.reduce((sum, v) => sum + v, 0) / values.length;

    return {
      start: this.start ?? 0,
      seconds: this.seconds,
      active: this.active,
      distance: this.distance,
      averageSpeed: this.seconds > 0 ? this.distance / this.seconds : 0,
      topSpeed: this.topSpeed,
      still: this.still,
      slipping: this.slipping,
      touching: this.touching,
      brownout: this.brownout,
      shots,
      made,
      gifted,
      missed,
      accuracy: landed === 0 ? null : made / landed,
      cycle: average(gaps),
      trip: average(trips),
      volley: average(volleys.map((v) => v.length)),
      tips: this.tipTimes.length,
      tipTimes: [...this.tipTimes],
      lowestVolts: isFinite(this.lowestVolts) ? this.lowestVolts : 0,
      peakAmps: this.peakAmps,
      stalls: [...this.stalls].filter(([, s]) => s >= 0.5).sort((a, b) => b[1] - a[1]),
      track: this.track
    };
  }
}

/** How far (m) from the middle of your HIVE most of these shots were taken. */
function middleDistance(shots: ShotRecord[], me: Alliance): number | null {
  if (shots.length < 3) return null;
  // Log frame: +y is the field's +x
  const hive = (me === "red" ? -1 : 1) * HIVE_SHAPE.pivotX;
  const sorted = shots.map((s) => Math.hypot(s.from[0], s.from[1] - hive)).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** What only the end of a full match tells. */
export type MatchEnd = {
  /** When AUTO ended your robot was clear of the wall (LEAVE), and in its LOADING ZONE (PARK). */
  left: boolean;
  autoParked: boolean;
  /** It was in there at the end of the match too. */
  parked: boolean;
  /** What the balls in your raised CELL were worth, and how many more POLLEN would have tipped it. */
  cellPoints: number;
  toTip: number;
};

/** Something to work on. `points` is about how many it could bring (null = nobody can say). */
export type Finding = { text: string; points: number | null };

/** What to work on, most costly first. An empty list means there is nothing to say yet. */
export function findings(run: RunSummary, me: Alliance, end: MatchEnd | null = null): Finding[] {
  if (run.seconds < 10) return [];
  const found: (Finding & { cost: number })[] = [];
  /** `cost` is what it is sorted by: about as many points. */
  const add = (cost: number, text: string) => found.push({ cost, text, points: null });
  const gain = (points: number, text: string) => found.push({ cost: points, text, points: Math.round(points) });
  const share = (seconds: number) => seconds / Math.max(run.active, 1);
  const percent = (v: number) => Math.round(v * 100) + "%";
  const s = (v: number) => v.toFixed(v < 10 ? 1 : 0) + " s";

  if (run.brownout > 0.05)
    add(
      10 + run.brownout,
      "The battery sagged to " +
        run.lowestVolts.toFixed(1) +
        " V and the hub cut the motors for " +
        s(run.brownout) +
        ". Limit how many motors pull hard at once."
    );
  if (run.gifted > 0)
    gain(
      2 * run.gifted * BALL_POINTS, // They get what you lose
      run.gifted +
        (run.gifted === 1 ? " shot went" : " shots went") +
        " into the " +
        (me === "red" ? "blue" : "red") +
        " HIVE. Check which HIVE your code aims at."
    );
  if (run.missed > 1) {
    const hits = middleDistance(
      run.shots.filter((shot) => shot.result === me),
      me
    );
    const misses = middleDistance(
      run.shots.filter((shot) => shot.result === "floor" || shot.result === "out"),
      me
    );
    let text = run.missed + " of " + (run.made + run.missed + run.gifted) + " shots missed.";
    if (hits !== null && misses !== null && Math.abs(hits - misses) > 0.2)
      text += ` Most misses came from ${misses.toFixed(1)} m away from your HIVE, most hits from ${hits.toFixed(1)} m.`;
    else text += " Hold still and let the flywheel get back up to speed before each shot.";
    gain(run.missed * BALL_POINTS, text);
  }
  if (run.trip !== null && run.volley !== null && run.shots.length > 0 && run.tipTimes.length + run.made > 0) {
    const loads = run.active / run.trip;
    if (loads > 2 && run.trip > SHORT_TRIP) {
      const more = run.active / (run.trip - FASTER) - loads;
      gain(
        more * run.volley * (run.accuracy ?? 0) * BALL_POINTS,
        `From one load of balls to the next it took ${s(run.trip)}. ${FASTER} s less each time makes a big difference.`
      );
    }
  }
  if (end !== null) {
    if (!end.parked) gain(POINTS.park, "You didn't end the match in your LOADING ZONE. Keep a few seconds for PARK.");
    if (!end.left) gain(POINTS.leave, "Your robot touched the wall when AUTO ended, so it got no LEAVE.");
    if (!end.autoParked) gain(POINTS.park, "Your autonomous didn't end in the LOADING ZONE. PARK counts in AUTO too.");
    const last = POINTS.tip - end.cellPoints;
    if (end.toTip > 0 && end.toTip <= 3 && last > 0)
      gain(last, end.toTip + " more POLLEN at the end would have tipped your HIVE once more.");
  }
  if (run.stalls.length > 0 && run.stalls[0][1] > 1)
    add(
      4 + run.stalls[0][1] / 5,
      run.stalls[0][0] +
        " pushed without turning for " +
        s(run.stalls[0][1]) +
        ". That heats the motor and drains the battery."
    );
  if (share(run.still) > 0.3)
    add(
      5 * share(run.still),
      "The robot stood still for " +
        percent(share(run.still)) +
        " of the time. Look for places to shoot or pick up on the move."
    );
  if (share(run.slipping) > 0.15)
    add(
      4 * share(run.slipping),
      "The wheels slipped " +
        percent(share(run.slipping)) +
        " of the time. Easing into full power gets you moving sooner."
    );
  if (share(run.touching) > 0.1)
    add(
      4 * share(run.touching),
      "You were up against a wall or the HIVE frame for " +
        s(run.touching) +
        ". Leave a little more room when you turn."
    );
  if (run.shots.length === 0 && run.seconds > 25) add(3, "No shots were taken in this run.");
  if (found.length === 0) add(0, "Clean run: no brownouts, no stalls, and little time lost.");
  return found.sort((a, b) => b.cost - a.cost).map(({ text, points }) => ({ text, points }));
}

/** The first few of them, as sentences. */
export function advice(run: RunSummary, me: Alliance, most = 3): string[] {
  return findings(run, me)
    .slice(0, most)
    .map(({ text }) => text);
}
