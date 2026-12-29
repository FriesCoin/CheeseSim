// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * A hood's position is how far it is tilted. At 0 it is flat and the ball goes straight up; tilted 25 deg the ball leaves at
 * 90 - 25 = 65 deg. The sign says which way: positive toward the front, negative toward the back (`shooter.back` swaps them).
 *
 * Older saved robots counted it in other ways, and are read here:
 * - format 1 (`launchDeg`): how far it tipped the shot down from a launch angle that was set on its own;
 * - format 2 (`fixedDeg`, no `format`): the launch angle itself. It was there for less than an hour, and people already typed tilts
 *   into it. A launch angle is above 0 and a tilt was typed as below 0, so they can be told apart;
 * - format 3: like today, but both signs shot toward the front. The team wanted -25 the other way, so its numbers stay.
 */

import type { Mechanism } from "./RobotSetup";

export const SETUP_FORMAT = 4;

/** 335 is the same tilt as -25. */
const tilt = (hoodDeg: number) => hoodDeg - 360 * Math.round(hoodDeg / 360);

/** The angle above level the ball leaves at (deg). */
export const launchAngle = (hoodDeg: number) => 90 - Math.abs(tilt(hoodDeg));

/** Whether it leaves toward the back. `swapped` = the setup's `shooter.back`. */
export const shootsBack = (hoodDeg: number, swapped: boolean) => tilt(hoodDeg) < 0 !== swapped;

const tidy = (v: number) => Number(v.toFixed(6)) + 0;
const list = (v: any): any[] => (Array.isArray(v) ? v.filter((x) => typeof x === "object" && x !== null) : []);
type Cad = Partial<Mechanism["cad"]>;

/** How a saved hood counts its positions: what it takes to get today's. */
type Reader = {
  at(position: number | undefined): number;
  /** Everything that turns with it runs the other way. */
  turned: boolean;
  /** Today's position where theirs is 0. */
  zero: number;
};

/** (null = it is today's already.) */
export function hoodReader(saved: any, hood: any): Reader | null {
  if (typeof saved !== "object" || saved === null || saved.format >= 3) return null;
  const shooter = saved.balls?.shooter;
  if (shooter?.fixedDeg === undefined) {
    const launch = typeof shooter?.launchDeg === "number" && isFinite(shooter.launchDeg) ? shooter.launchDeg : 60;
    return { at: (p = 0) => tidy(p + 90 - launch), turned: false, zero: 90 - launch };
  }
  const drives = list(hood.drives);
  const typed = drives.length > 0 ? drives.every((d) => !(d.atPos > 0)) : !(hood.start > 0);
  // Launch angles somebody left beside typed tilts are counted as those were: below 0
  if (typed) return { at: (p = 0) => (p > 0 ? tidy(p - 90) : p), turned: false, zero: 0 };
  return { at: (p = 0) => (p > 0 ? tidy(90 - p) : p), turned: true, zero: 90 };
}

/** How a hood is linked to its CAD part: the same picture. */
export function readHoodCad(cad: Cad, saved: any, { at, turned }: Reader): Cad {
  // Format 1 turned the part by `restDeg` at position 0; since then it is the position at which the CAD shows it
  const first = saved.balls?.shooter?.fixedDeg === undefined;
  const restDeg = at(first ? (cad.reverse === true ? 1 : -1) * (cad.restDeg ?? 0) : cad.restDeg);
  return { ...cad, reverse: (cad.reverse === true) !== turned, restDeg };
}

/** A saved setup with its hoods' positions as they are counted today. */
export function readHoods(saved: any): any {
  if (typeof saved !== "object" || saved === null || saved.format >= 3) return saved;
  const first = saved.balls?.shooter?.fixedDeg === undefined;
  const readers = new Map<string, Reader>();
  const flip = (thing: any, { turned }: Reader) => (thing.flip === true) !== turned;
  const mechanisms = list(saved.mechanisms).map((m) => {
    const reader = m.kind === "hood" ? hoodReader(saved, m) : null;
    if (reader === null) return m;
    readers.set(m.id, reader);
    const { at, turned, zero } = reader;
    const load = m.loadAngleDeg ?? 0;
    const hood = {
      ...m,
      drives: list(m.drives).map((d) => ({ ...d, flip: flip(d, reader), atPos: at(d.atPos) })),
      start: at(m.start),
      loadAngleDeg: turned ? tidy(90 - load) : first ? tidy(load - zero + 90) : load,
      cad: readHoodCad(m.cad ?? {}, saved, reader)
    };
    if (m.min === null || m.max === null) return hood;
    const stops = [at(m.min), at(m.max ?? 30)].sort((a, b) => a - b);
    return { ...hood, min: stops[0], max: stops[1], start: Math.max(stops[0], Math.min(stops[1], hood.start)) };
  });
  const encoders = list(saved.encoders).map((e) => {
    const reader = String(e.source).startsWith("mech:") ? readers.get(e.source.slice(5)) : undefined;
    return reader === undefined ? e : { ...e, flip: flip(e, reader) };
  });
  const sensors = list(saved.sensors).map((s) => {
    const reader = readers.get(s.mechanism);
    if (reader === undefined) return s;
    if (s.kind === "limit") return { ...s, zero: reader.at(s.zero) };
    if (s.kind !== "absoluteEncoder") return s;
    // What it reads where the position is 0 now
    const back = (s.flip === true ? -1 : 1) * (reader.turned ? reader.zero : -reader.zero) * (s.ratio ?? 1);
    const turns = (s.zero ?? 0) + back / 360;
    return { ...s, flip: flip(s, reader), zero: tidy(turns - Math.floor(turns)) };
  });
  const gates = list(saved.balls?.gates).map((g) => {
    const reader = readers.get(g.mechanism);
    return reader === undefined ? g : { ...g, openFrom: reader.at(g.openFrom), openTo: reader.at(g.openTo) };
  });
  const { launchDeg, ...shooter } = saved.balls?.shooter ?? {};
  return {
    ...saved,
    mechanisms,
    encoders,
    sensors,
    balls: { ...saved.balls, gates, shooter: { ...shooter, fixedDeg: shooter.fixedDeg ?? launchDeg ?? 60 } }
  };
}
