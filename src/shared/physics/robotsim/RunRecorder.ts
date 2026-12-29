// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Remembers what the Drive Sim's field looked like, so a run can be watched again: instant replay, slow motion, and the
 * ghost of your best match.
 *
 * Every view is packed into 16-bit whole numbers (0.1 mm, 0.0001 rad), about 0.7 KB each, so a whole match takes a few MB.
 * Pure, so `npm run test:extras` can check it.
 */

import type { Vector3 } from "../vector";
import type { OtherRobot } from "./Bots";
import type { RobotSimView } from "./RobotSim";

type Quaternion = [number, number, number, number];

/** What a replay needs to draw one moment: the parts of a RobotSimView that can be seen or heard. */
export type ReplayMoment = Pick<
  RobotSimView,
  | "t"
  | "pose"
  | "parts"
  | "pollen"
  | "held"
  | "others"
  | "nectarRed"
  | "nectarBlue"
  | "hives"
  | "tips"
  | "fired"
  | "scored"
>;

/** A meter in packed units: 0.1 mm steps reach 3.2 m, more than any spot on the field or above it. */
const LENGTH = 1e4;
const UNIT = 32767;
/** The robot turns past 3.2 rad, so its heading is packed after wrapping to half a turn either way. */
const ANGLE = 1e4;
/** Two moments' balls further apart than this (m) aren't the same ball: don't glide between them. */
const SAME_BALL = 0.35;
/** Nearer than this (m) it is the same one for sure. */
const HARDLY_MOVED = 0.005;

function wrap(angle: number): number {
  return angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
}

/** The other robots' names, packed as their place in this list. */
const botNames: string[] = [];

function mixPose(a: ReplayMoment["pose"], b: ReplayMoment["pose"], f: number): ReplayMoment["pose"] {
  return [mix(a[0], b[0], f), mix(a[1], b[1], f), a[2] + wrap(b[2] - a[2]) * f];
}

function pack(v: ReplayMoment): Int16Array {
  const out: number[] = [];
  const clip = (n: number) => Math.max(-32768, Math.min(32767, Math.round(n)));
  const points = (list: Vector3[]) => {
    out.push(list.length);
    for (const p of list) for (const n of p) out.push(clip(n * LENGTH));
  };
  const placed = (p: Vector3, q: Quaternion) => {
    for (const n of p) out.push(clip(n * LENGTH));
    for (const n of q) out.push(clip(n * UNIT));
  };
  out.push(clip(v.pose[0] * LENGTH), clip(v.pose[1] * LENGTH), clip(wrap(v.pose[2]) * ANGLE));
  out.push(v.tips[0], v.tips[1], v.fired, v.scored);
  for (const list of [v.pollen, v.held, v.nectarRed, v.nectarBlue]) points(list);
  out.push(v.hives.length);
  for (const h of v.hives) placed(h.translation, h.quaternion);
  out.push(v.parts.length);
  for (const p of v.parts) {
    out.push(p.part);
    placed(p.translation, p.quaternion);
  }
  out.push(v.others.length);
  for (const { name, alliance, pose, holding, nectar } of v.others) {
    if (!botNames.includes(name)) botNames.push(name);
    out.push(botNames.indexOf(name), alliance === "red" ? 0 : 1, holding, nectar);
    out.push(clip(pose[0] * LENGTH), clip(pose[1] * LENGTH), clip(wrap(pose[2]) * ANGLE));
  }
  return Int16Array.from(out);
}

function unpack(t: number, data: Int16Array): ReplayMoment {
  let i = 0;
  const points = (): Vector3[] => {
    const list: Vector3[] = [];
    for (let n = data[i++]; n > 0; n--) list.push([data[i++] / LENGTH, data[i++] / LENGTH, data[i++] / LENGTH]);
    return list;
  };
  const placed = () => ({
    translation: [data[i++] / LENGTH, data[i++] / LENGTH, data[i++] / LENGTH] as Vector3,
    quaternion: [data[i++] / UNIT, data[i++] / UNIT, data[i++] / UNIT, data[i++] / UNIT] as Quaternion
  });
  const pose: [number, number, number] = [data[i++] / LENGTH, data[i++] / LENGTH, data[i++] / ANGLE];
  const tips: [number, number] = [data[i++], data[i++]];
  const fired = data[i++];
  const scored = data[i++];
  const [pollen, held, nectarRed, nectarBlue] = [points(), points(), points(), points()];
  const hives = Array.from({ length: data[i++] }, placed);
  const parts = Array.from({ length: data[i++] }, () => ({ part: data[i++], ...placed() }));
  const others = Array.from({ length: data[i++] }, (): OtherRobot => {
    const name = botNames[data[i++]];
    const alliance = data[i++] === 0 ? "red" : "blue";
    const holding = data[i++];
    const nectar = data[i++];
    return { name, alliance, holding, nectar, pose: [data[i++] / LENGTH, data[i++] / LENGTH, data[i++] / ANGLE] };
  });
  return { t, pose, tips, fired, scored, pollen, held, nectarRed, nectarBlue, hives, parts, others };
}

const mix = (a: number, b: number, f: number) => a + (b - a) * f;

const apart = (p: Vector3, q: Vector3) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;

/** The ball clearly nearer to `p` than `q` is, if there is one. */
function nearer(p: Vector3, q: Vector3 | undefined, list: Vector3[]): Vector3 | undefined {
  let found = q;
  let least = q === undefined ? Infinity : apart(p, q) / 4;
  for (const other of list) {
    const d = apart(p, other);
    if (d < least) [found, least] = [other, d];
  }
  return found;
}

/**
 * Where a ball is in the other moment (null = it isn't there: picked up, shot or scored in between). Mostly it has the same number. When
 * one is gone, the numbers after it move up.
 */
function sameBall(number: number, list: Vector3[], others: Vector3[]): Vector3 | null {
  const p = list[number];
  const guess: Vector3 | undefined = others[number];
  if (guess !== undefined && apart(p, guess) < HARDLY_MOVED ** 2) return guess;
  const found = nearer(p, guess, others);
  if (found === undefined || apart(p, found) > SAME_BALL ** 2) return null;
  return nearer(found, p, list) === p ? found : null; // It may be somebody else's
}

function mixPoints(a: Vector3[], b: Vector3[], f: number): Vector3[] {
  const [near, other, share] = f < 0.5 ? [a, b, f] : [b, a, 1 - f];
  return near.map((p, i) => {
    const q = sameBall(i, near, other);
    return q === null ? p : [mix(p[0], q[0], share), mix(p[1], q[1], share), mix(p[2], q[2], share)];
  });
}

function mixTurn(a: Quaternion, b: Quaternion, f: number): Quaternion {
  const side = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  const q = a.map((v, i) => mix(v, side * b[i], f)) as Quaternion;
  const length = Math.hypot(...q) || 1;
  return q.map((v) => v / length) as Quaternion;
}

/** The moment `f` of the way (0 to 1) from one to the next. */
export function between(a: ReplayMoment, b: ReplayMoment, f: number): ReplayMoment {
  if (f <= 0) return a;
  if (f >= 1) return b;
  const jumped = Math.hypot(a.pose[0] - b.pose[0], a.pose[1] - b.pose[1]) > SAME_BALL;
  const near = f < 0.5 ? a : b;
  return {
    ...near,
    t: mix(a.t, b.t, f),
    pose: jumped
      ? near.pose
      : [mix(a.pose[0], b.pose[0], f), mix(a.pose[1], b.pose[1], f), a.pose[2] + wrap(b.pose[2] - a.pose[2]) * f],
    others: jumped
      ? near.others
      : a.others.map((o, i) => ({ ...o, pose: mixPose(o.pose, b.others[i]?.pose ?? o.pose, f) })),
    pollen: mixPoints(a.pollen, b.pollen, f),
    held: jumped ? near.held : mixPoints(a.held, b.held, f),
    nectarRed: mixPoints(a.nectarRed, b.nectarRed, f),
    nectarBlue: mixPoints(a.nectarBlue, b.nectarBlue, f),
    hives: a.hives.map((h, i) => ({
      ...h,
      quaternion: mixTurn(h.quaternion, b.hives[i]?.quaternion ?? h.quaternion, f)
    })),
    parts: a.parts.map((p) => {
      const next = b.parts.find((n) => n.part === p.part);
      if (next === undefined) return p;
      return {
        part: p.part,
        translation: p.translation.map((v, i) => mix(v, next.translation[i], f)) as Vector3,
        quaternion: mixTurn(p.quaternion, next.quaternion, f)
      };
    })
  };
}

export default class RunRecorder {
  private times: number[] = [];
  private frames: Int16Array[] = [];
  /** Frames dropped from the front, so trimming doesn't move the whole array every time. */
  private first = 0;

  /** @param keepSeconds How much to remember: anything older is dropped. */
  constructor(private keepSeconds = 200) {}

  clear() {
    this.times = [];
    this.frames = [];
    this.first = 0;
  }

  isEmpty(): boolean {
    return this.times.length === this.first;
  }

  /** Adds a moment. `t` is a clock that never goes back (the view's own starts over with each new robot). */
  add(t: number, view: ReplayMoment) {
    if (!this.isEmpty() && t <= this.times[this.times.length - 1]) return;
    this.times.push(t);
    this.frames.push(pack(view));
    while (this.times[this.first] < t - this.keepSeconds) this.first++;
    if (this.first > 1000) {
      this.times.splice(0, this.first);
      this.frames.splice(0, this.first);
      this.first = 0;
    }
  }

  start(): number {
    return this.times[this.first] ?? 0;
  }

  end(): number {
    return this.times[this.times.length - 1] ?? 0;
  }

  bytes(): number {
    let total = 0;
    for (let i = this.first; i < this.frames.length; i++) total += this.frames[i].byteLength;
    return total;
  }

  /** What the field looked like at `t` (null = nothing recorded). Glides between moments, for slow motion. */
  at(t: number): ReplayMoment | null {
    if (this.isEmpty()) return null;
    // The last moment not after t
    let low = this.first;
    let high = this.times.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.times[middle] <= t) low = middle;
      else high = middle - 1;
    }
    const a = unpack(this.times[low], this.frames[low]);
    if (low + 1 >= this.times.length || t <= a.t) return a;
    const b = unpack(this.times[low + 1], this.frames[low + 1]);
    return between(a, b, (t - a.t) / (b.t - a.t));
  }
}

// -------------------------------------------------------------------------------------------- Ghost

/** The path of a whole match, small enough to keep: x, y (mm) and heading (mrad), GHOST_HZ times a second. */
export type GhostTrack = { score: number; made: string; xyh: number[] };

export const GHOST_HZ = 20;

/** Writes down a robot's path from START, to race against later. */
export class GhostWriter {
  private xyh: number[] = [];

  /** @param t Seconds since the match started. */
  add(t: number, pose: [number, number, number]) {
    while (this.xyh.length / 3 <= t * GHOST_HZ) {
      this.xyh.push(Math.round(pose[0] * 1000), Math.round(pose[1] * 1000), Math.round(wrap(pose[2]) * 1000));
    }
  }

  finish(score: number, made: string): GhostTrack {
    return { score, made, xyh: this.xyh };
  }
}

/** Where the ghost is `t` seconds after START (null = before it started or after it finished). */
export function ghostPose(ghost: GhostTrack, t: number): [number, number, number] | null {
  const at = t * GHOST_HZ;
  const i = Math.floor(at);
  if (t < 0 || (i + 1) * 3 + 2 >= ghost.xyh.length) return null;
  const f = at - i;
  const [x, y, h, x2, y2, h2] = ghost.xyh.slice(i * 3, i * 3 + 6).map((v) => v / 1000);
  return [mix(x, x2, f), mix(y, y2, f), h + wrap(h2 - h) * f];
}

/** Reads a saved ghost, or null if it isn't one. */
export function readGhost(saved: unknown): GhostTrack | null {
  if (typeof saved !== "object" || saved === null) return null;
  const { score, made, xyh } = saved as Partial<GhostTrack>;
  if (typeof score !== "number" || !Array.isArray(xyh) || xyh.length % 3 !== 0) return null;
  if (!xyh.every((v) => typeof v === "number" && isFinite(v))) return null;
  return { score, made: typeof made === "string" ? made : "", xyh };
}
