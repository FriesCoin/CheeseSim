// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** The Drive Sim's past matches and the ghost of the best one, kept on this computer (browser storage). */

import { GhostTrack, readGhost } from "../shared/physics/robotsim/RunRecorder";

const RUNS_KEY = "cheesescope.driveSimRuns";
const GHOST_KEY = "cheesescope.driveSimGhost";
const KEPT = 30;

export type PastRun = {
  /** When it was played (ms). */
  at: number;
  points: number;
  tips: number;
  accuracy: number | null;
};

function read(key: string): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is full or off: the run just isn't remembered
  }
}

/** Oldest first. */
export function pastRuns(): PastRun[] {
  const saved = read(RUNS_KEY);
  if (!Array.isArray(saved)) return [];
  return saved.filter((r) => typeof r?.at === "number" && typeof r?.points === "number" && typeof r?.tips === "number");
}

/** Remembers a finished match. Its path becomes the ghost if it beats the best one so far. True = a new best. */
export function rememberRun(run: PastRun, ghost: GhostTrack): boolean {
  const before = pastRuns();
  write(RUNS_KEY, [...before, run].slice(-KEPT));
  const best = bestGhost();
  if (best !== null && best.score >= ghost.score) return false;
  write(GHOST_KEY, ghost);
  return before.length > 0;
}

export function bestGhost(): GhostTrack | null {
  return readGhost(read(GHOST_KEY));
}

export function forgetRuns() {
  try {
    window.localStorage.removeItem(RUNS_KEY);
    window.localStorage.removeItem(GHOST_KEY);
  } catch {
    // Nothing was saved then
  }
}
