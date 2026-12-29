// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Says how evenly the balls of a burst came out, and what a late one waited for. Often it is the team's own code: it closes the
 * stopper or stops the rollers for a moment, and nobody can see that from outside.
 */

/** What can keep the next ball from the flywheel. */
export type HeldBy = "stopper" | "rollers" | "wheel";

/** A burst is over when nothing came for this long (s). */
const OVER_AFTER = 0.7;
/** Late = this much longer than the shortest wait in the burst, and at least that much (s). */
const LATE = 1.35;
const LATE_BY = 0.02;

const WHY: Record<HeldBy, string> = {
  stopper: "waited for the stopper: your code had closed it",
  rollers: "waited for the rollers: your code had stopped them",
  wheel: "waited for the flywheel: it was too slow to take a ball"
};
const nth = (n: number) => n + (["st", "nd", "rd"][n - 1] ?? "th");
const list = (words: string[]) => words.join(", ").replace(/, ([^,]*)$/, " and $1");

export default class BurstLog {
  /** When each ball left (s), and what the one after it was held up by, and for how long. */
  private shots: { t: number; held: Partial<Record<HeldBy, number>> }[] = [];

  shot(t: number) {
    this.shots.push({ t, held: {} });
  }

  /** Whether a burst is going on: only then `hold` has something to count. */
  isOn(): boolean {
    return this.shots.length > 0;
  }

  /** Something kept the next ball from the flywheel for `dt` seconds. */
  hold(by: HeldBy, dt: number) {
    const { held } = this.shots[this.shots.length - 1];
    held[by] = (held[by] ?? 0) + dt;
  }

  /** The line for the log, once a burst of at least two balls is over. */
  take(now: number): string | null {
    const { shots } = this;
    if (shots.length === 0 || now - shots[shots.length - 1].t < OVER_AFTER) return null;
    this.shots = [];
    if (shots.length < 2) return null;
    const waits = shots.slice(1).map(({ t }, i) => t - shots[i].t);
    const least = Math.min(...waits);
    const late = waits.flatMap((wait, i) => {
      if (wait < least * LATE || wait < least + LATE_BY) return [];
      const [by, seconds] = (Object.entries(shots[i].held) as [HeldBy, number][]).reduce(
        (most, one) => (one[1] > most[1] ? one : most),
        ["wheel", 0] as [HeldBy, number]
      );
      // (Shorter than that, it can't be why)
      const why = seconds < 0.3 * (wait - least) ? "wasn't at the flywheel yet" : WHY[by];
      return ["The " + nth(i + 2) + " one " + why + "."];
    });
    const apart = list(waits.map((wait) => (wait * 1000).toFixed(0)));
    return [shots.length + " balls, " + apart + " ms apart.", ...late].join(" ");
  }
}
