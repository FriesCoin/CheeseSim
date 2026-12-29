// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * An alliance's human player in the Drive Sim: brings its 5 NECTAR into the LOADING ZONE when the rules allow it (G426):
 * one for each HIVE TIP, and whatever is left in the last minute. Pure (npm run test:match).
 */

import type { LiveScore } from "../FieldScore";
import type { Alliance } from "../GamePresets";

/** NECTAR waiting in the ALLIANCE AREA at the start, and when all of it may come in (s left). */
export const NECTAR_WAITING = 5;
const ALL_OPEN = 60;
/** From seeing a TIP to having the NECTAR down, and between two of them (s). */
const REACTION = 1.5;
const BETWEEN = 1;

export default class HumanPlayer {
  private entered = 0;
  private allowed = 0;
  private next = 0;

  /** @param enter Puts one down. `spot` 0 to 4: where in the LOADING ZONE. */
  constructor(
    readonly alliance: Alliance,
    private enter: (spot: number) => void
  ) {}

  /** The field was restocked. */
  newMatch() {
    this.entered = 0;
    this.allowed = 0;
    this.next = 0;
  }

  /** NECTAR brought in so far. */
  getEntered(): number {
    return this.entered;
  }

  /**
   * @param time Sim clock (s). It never goes back.
   * @param blocked One of its robots is in the LOADING ZONE: hands off until it has gone (G425, G427).
   */
  update(time: number, score: LiveScore | null, blocked: boolean) {
    if (score === null || !["AUTONOMOUS", "TRANSITION", "TELEOP"].includes(score.period)) return;
    if (score.period === "TELEOP" && score.clock === 0) return; // Over, though the last balls still roll
    const lastMinute = score.period === "TELEOP" && score.clock <= ALL_OPEN;
    const allowed = lastMinute ? NECTAR_WAITING : Math.min(NECTAR_WAITING, score[this.alliance].tips);
    if (allowed > this.allowed) {
      this.allowed = allowed;
      this.next = Math.max(this.next, time + REACTION);
    }
    if (this.entered >= this.allowed || time < this.next || blocked) return;
    this.enter(this.entered);
    this.entered++;
    this.next = time + BETWEEN;
  }
}
