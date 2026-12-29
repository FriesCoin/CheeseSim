// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Notices when your robot shoots a ball and when it picks one up. `src/hub/ballSounds.ts` has the sounds. */

import type { RobotSimView } from "./RobotSim";

export type BallCue = "shot" | "pickup";
type Counts = Pick<RobotSimView, "t" | "fired" | "holding">;

export default class BallCues {
  private last: Counts | null = null;

  update({ t, fired, holding }: Counts): BallCue[] {
    const last = this.last;
    this.last = { t, fired, holding };
    // A new robot or a restocked field: nothing happened, it was set up
    if (last === null || t <= last.t || fired < last.fired) return [];
    const shot = fired - last.fired;
    const cues: BallCue[] = [];
    if (shot > 0) cues.push("shot");
    if (holding + shot > last.holding) cues.push("pickup");
    return cues;
  }
}
