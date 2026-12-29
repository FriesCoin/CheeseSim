// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * A hood's position is the angle the ball leaves at. In setups saved before that (`launchDeg` in them), it was how far the hood
 * tipped the shot down from a launch angle that was set on its own. This turns those into the new ones, for the same robot: every
 * position p becomes launch angle - p, so everything that turns with the hood runs the other way.
 */

import type { Mechanism } from "./RobotSetup";

/** The launch angle a setup from before was made with (null = it is a new one). */
export function oldLaunchAngle(saved: any): number | null {
  if (typeof saved !== "object" || saved === null || saved.balls?.shooter?.fixedDeg !== undefined) return null;
  const angle = saved.balls?.shooter?.launchDeg;
  return typeof angle === "number" && isFinite(angle) ? angle : 60;
}

const tidy = (v: number) => Number(v.toFixed(6));

/** How a hood is linked to its CAD part: the same picture, from the new positions. */
export function newHoodCad(cad: Partial<Mechanism["cad"]>, launch: number): Partial<Mechanism["cad"]> {
  const sign = cad.reverse === true ? -1 : 1;
  return { ...cad, reverse: cad.reverse !== true, restDeg: tidy(launch + sign * (cad.restDeg ?? 0)) };
}

/** A saved setup with its hoods' positions as launch angles. New ones come back as they are. */
export function newHoods(saved: any): any {
  const launch = oldLaunchAngle(saved);
  if (launch === null) return saved;
  const list = (v: any): any[] => (Array.isArray(v) ? v.filter((x) => typeof x === "object" && x !== null) : []);
  const at = (position: number | undefined) => tidy(launch - (position ?? 0));
  const hoods = new Set(
    list(saved.mechanisms)
      .filter((m) => m.kind === "hood")
      .map((m) => m.id)
  );
  const mechanisms = list(saved.mechanisms).map((m) =>
    m.kind !== "hood"
      ? m
      : {
          ...m,
          drives: list(m.drives).map((d) => ({ ...d, flip: d.flip !== true, atPos: at(d.atPos) })),
          min: m.max === null ? null : at(m.max ?? 30),
          max: m.min === null ? null : at(m.min),
          start: at(m.start),
          loadAngleDeg: tidy(90 - launch - (m.loadAngleDeg ?? 0)),
          cad: newHoodCad(m.cad ?? {}, launch)
        }
  );
  const encoders = list(saved.encoders).map((e) =>
    String(e.source).startsWith("mech:") && hoods.has(e.source.slice(5)) ? { ...e, flip: e.flip !== true } : e
  );
  const sensors = list(saved.sensors).map((s) => {
    if (!hoods.has(s.mechanism)) return s;
    if (s.kind === "limit") return { ...s, zero: at(s.zero) };
    if (s.kind !== "absoluteEncoder") return s;
    const zero = (s.zero ?? 0) + ((s.flip === true ? -1 : 1) * launch * (s.ratio ?? 1)) / 360;
    return { ...s, flip: s.flip !== true, zero: tidy(zero - Math.floor(zero)) };
  });
  const gates = list(saved.balls?.gates).map((g) =>
    hoods.has(g.mechanism) ? { ...g, openFrom: at(g.openFrom), openTo: at(g.openTo) } : g
  );
  const { launchDeg: _, ...shooter } = saved.balls?.shooter ?? {};
  return {
    ...saved,
    mechanisms,
    encoders,
    sensors,
    balls: { ...saved.balls, gates, shooter: { ...shooter, fixedDeg: launch } }
  };
}
