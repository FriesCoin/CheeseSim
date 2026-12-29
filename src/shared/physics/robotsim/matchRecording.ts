// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Finds the match clock's sounds in a recording of a whole match (a timer video, for example). Between them it is quiet, and they
 * come at the same moments in every match, so the start is where the most of them fit. No names or settings are needed.
 */

import { AUTO_SECONDS, TELEOP_SECONDS } from "../FieldScore";
import type { MatchCue } from "./MatchCues";
import { TRANSITION_SECONDS } from "./MatchRunner";

const TELEOP = AUTO_SECONDS + TRANSITION_SECONDS;
const END = TELEOP + TELEOP_SECONDS;
/** When each sound comes, in seconds after the start of AUTO. */
const TIMES: [MatchCue, number][] = [
  ["charge", 0],
  ["autoEnd", AUTO_SECONDS],
  ["pickUp", TELEOP - 6],
  ["three", TELEOP - 3],
  ["two", TELEOP - 2],
  ["one", TELEOP - 1],
  ["teleop", TELEOP],
  ["lastMinute", END - 60],
  ["whistle", END - 20],
  ["matchEnd", END]
];
/** The ones that tell where the match is: far apart, and in every version of the clock. */
const LANDMARKS: MatchCue[] = ["autoEnd", "teleop", "lastMinute", "whistle", "matchEnd"];
const LANDMARKS_NEEDED = 4;
/** How far a sound may be from its moment (s). */
const OFF_BY = 0.45;

/** The recording is looked at in steps of this long (s). */
const STEP = 0.01;
/** So long it is quiet before a new sound, and so long after a sound that is over (steps). */
const BEFORE = 4;
const AFTER = 50;
/** Lets a sound ring out (steps). */
const RING = 25;
const LONGEST = 800;

/** Where a sound is in the recording (samples). */
export type Cut = { from: number; to: number };

/**
 * @param sound The recording, one array for each channel.
 * @param rate Samples per second.
 * @returns Where each sound is, or null if there is no match in it.
 */
export function cutMatch(sound: Float32Array[], rate: number): Map<MatchCue, Cut> | null {
  const size = Math.round(rate * STEP);
  const levels = loudness(sound, size);
  if (levels.length * STEP < TELEOP_SECONDS) return null;
  const sorted = [...levels].sort((a, b) => a - b);
  const quiet = sorted[Math.floor(sorted.length * 0.2)];
  const loudest = sorted[sorted.length - 1];
  const limit = Math.max(quiet + 12, loudest - 35);
  const loud = levels.map((level) => level > limit);

  const starts: number[] = [];
  let silence = BEFORE;
  loud.forEach((on, i) => {
    if (on && silence >= BEFORE) starts.push(i);
    silence = on ? 0 : silence + 1;
  });
  const nearest = (at: number): number | null => {
    let best: number | null = null;
    for (const start of starts) if (best === null || Math.abs(start - at) < Math.abs(best - at)) best = start;
    return best !== null && Math.abs(best - at) * STEP <= OFF_BY ? best : null;
  };

  let match: { start: number; fits: number; off: number } | null = null;
  for (const start of starts) {
    let fits = 0;
    let off = 0;
    for (const [cue, seconds] of TIMES) {
      if (!LANDMARKS.includes(cue)) continue;
      const at = start + seconds / STEP;
      const found = nearest(at);
      if (found === null) continue;
      fits++;
      off += Math.abs(found - at);
    }
    if (match === null || fits > match.fits || (fits === match.fits && off < match.off)) match = { start, fits, off };
  }
  if (match === null || match.fits < LANDMARKS_NEEDED) return null;

  const found: [MatchCue, number][] = [];
  for (const [cue, seconds] of TIMES) {
    const at = nearest(match.start + seconds / STEP);
    if (at !== null && !found.some(([, other]) => other === at)) found.push([cue, at]);
  }
  const cuts = new Map<MatchCue, Cut>();
  found.forEach(([cue, start], i) => {
    const next = Math.min(found[i + 1]?.[1] ?? Infinity, start + LONGEST, loud.length);
    let last = start;
    for (let at = start; at < next && at - last < AFTER; at++) if (loud[at]) last = at;
    // One step early: the sound begins somewhere inside its first one
    cuts.set(cue, { from: Math.max(0, start - 1) * size, to: Math.min(next - 1, last + RING) * size });
  });
  return cuts;
}

/** How loud each step is (dB). A steady offset, which poor recordings have, doesn't count. */
function loudness(sound: Float32Array[], size: number): number[] {
  const levels: number[] = [];
  for (let at = 0; at + size <= (sound[0]?.length ?? 0); at += size) {
    let power = 0;
    for (const channel of sound) {
      let sum = 0;
      let squares = 0;
      for (let i = at; i < at + size; i++) {
        sum += channel[i];
        squares += channel[i] ** 2;
      }
      power += Math.max(0, squares / size - (sum / size) ** 2);
    }
    levels.push(10 * Math.log10(power / sound.length + 1e-10));
  }
  return levels;
}
