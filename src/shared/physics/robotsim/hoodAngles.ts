// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * A hood's position is how far it is tilted: at 0 it is flat and the ball goes straight up, tilted 25 deg (-25 or 25, as the team
 * counts) the ball leaves at 65 deg.
 *
 * Older saved robots counted it in other ways, and are turned into this one, for the same robot:
 * - format 1 (`launchDeg`): how far it tipped the shot down from a launch angle that was set on its own;
 * - format 2 (`fixedDeg`, no `format`): the launch angle itself. It was there for less than an hour, and people already typed tilts
 *   into it. A launch angle is above 0 and a tilt was typed as below 0, so they can be told apart.
 */

import type { Mechanism } from "./RobotSetup";

export const SETUP_FORMAT = 3;

/** The angle above level the ball leaves at (deg). */
export const launchAngle = (hoodDeg: number) => 90 - Math.abs(hoodDeg);

const tidy = (v: number) => Number(v.toFixed(6)) + 0;
const list = (v: any): any[] => (Array.isArray(v) ? v.filter((x) => typeof x === "object" && x !== null) : []);
type Cad = Partial<Mechanism["cad"]>;

/** How a saved setup counts its hoods' positions: what it takes to get today's. */
type Reader = {
  /** A position. */
  at(position: number | undefined): number;
  /** Everything that turns with it runs the other way. */
  turned: boolean;
  /** Today's position where theirs is 0. */
  zero: number;
};

/** (null = it is today's already.) */
export function hoodReader(saved: any): Reader | null {
  if (typeof saved !== "object" || saved === null || saved.format === SETUP_FORMAT) return null;
  const shooter = saved.balls?.shooter;
  if (shooter?.fixedDeg !== undefined) {
    return { at: (p = 0) => (p > 0 ? tidy(p - 90) : p), turned: false, zero: -90 };
  }
  const launch = typeof shooter?.launchDeg === "number" && isFinite(shooter.launchDeg) ? shooter.launchDeg : 60;
  return { at: (p = 0) => tidy(launch - 90 - p), turned: true, zero: launch - 90 };
}

/** How a hood is linked to its CAD part: the same picture. */
export function readHoodCad(cad: Cad, { at, turned }: Reader): Cad {
  if (!turned) return { ...cad, restDeg: at(cad.restDeg) };
  const sign = cad.reverse === true ? -1 : 1;
  return { ...cad, reverse: cad.reverse !== true, restDeg: at(-sign * (cad.restDeg ?? 0)) };
}

/** A saved setup with its hoods' positions as they are counted today. */
export function readHoods(saved: any): any {
  const reader = hoodReader(saved);
  if (reader === null) return saved;
  const { at, turned, zero } = reader;
  const flip = (thing: any) => (turned ? thing.flip !== true : thing.flip === true);
  /** Ids of the hoods, and whether their 0 moved (not for one whose tilt was typed in already). */
  const moved = new Map<string, boolean>();
  const mechanisms = list(saved.mechanisms).map((m) => {
    if (m.kind !== "hood") return m;
    const drives = list(m.drives);
    const shifted = turned || drives.some((d) => d.atPos > 0) || m.start > 0;
    moved.set(m.id, shifted);
    const load = m.loadAngleDeg ?? 0;
    const hood = {
      ...m,
      drives: drives.map((d) => ({ ...d, flip: flip(d), atPos: at(d.atPos) })),
      start: at(m.start),
      loadAngleDeg: turned ? tidy(90 - zero - load) : shifted ? tidy(load + 90) : load,
      cad: readHoodCad(m.cad ?? {}, reader)
    };
    if (m.min === null || m.max === null) return hood;
    const stops = [at(m.min), at(m.max ?? 30)].sort((a, b) => a - b);
    return { ...hood, min: stops[0], max: stops[1], start: Math.max(stops[0], Math.min(stops[1], hood.start)) };
  });
  const encoders = list(saved.encoders).map((e) =>
    String(e.source).startsWith("mech:") && moved.has(e.source.slice(5)) ? { ...e, flip: flip(e) } : e
  );
  const sensors = list(saved.sensors).map((s) => {
    if (!moved.has(s.mechanism)) return s;
    if (s.kind === "limit") return { ...s, zero: at(s.zero) };
    if (s.kind !== "absoluteEncoder" || !moved.get(s.mechanism)) return s;
    // What it reads where the position is 0 now
    const turns = (s.zero ?? 0) + ((s.flip === true ? -1 : 1) * (turned ? zero : -zero) * (s.ratio ?? 1)) / 360;
    return { ...s, flip: flip(s), zero: tidy(turns - Math.floor(turns)) };
  });
  const gates = list(saved.balls?.gates).map((g) =>
    moved.has(g.mechanism) ? { ...g, openFrom: at(g.openFrom), openTo: at(g.openTo) } : g
  );
  const { launchDeg, ...shooter } = saved.balls?.shooter ?? {};
  return {
    ...saved,
    format: SETUP_FORMAT,
    mechanisms,
    encoders,
    sensors,
    balls: { ...saved.balls, gates, shooter: { ...shooter, fixedDeg: shooter.fixedDeg ?? launchDeg ?? 60 } }
  };
}
