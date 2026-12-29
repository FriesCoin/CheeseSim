// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** What is given up on a computer that can't keep up, one step at a time. Shadows never go away. */
const STEPS = [
  { share: 1, every: 1, corners: true, samples: 4 },
  { share: 0.85, every: 1, corners: true, samples: 4 },
  { share: 0.72, every: 2, corners: true, samples: 4 },
  { share: 0.62, every: 2, corners: false, samples: 2 },
  { share: 0.52, every: 3, corners: false, samples: 2 },
  { share: 0.42, every: 3, corners: false, samples: 2 }
];
/** Slower than this (ms a frame, about 45 a second) is too slow to drive with. */
const SLOW_MS = 22;
/** This much of it in a row (ms) before giving something up. */
const PATIENCE_MS = 1200;
/** A fast frame makes up for this much of its own time in slow ones. */
const CREDIT = 1.2;
/** A frame doesn't count for more than this (ms): a few very long ones are something being loaded, not a slow computer. */
const MOST_MS = 100;
/** A gap longer than this (ms) is a pause: the window was hidden, or nothing moved. */
const PAUSE_MS = 1500;
/** After this long without trouble (ms) it tries the step before: maybe the computer was only busy, building the robot code. */
const RETRY_MS = 25000;
/** If that is too much within this time (ms), it doesn't try again for a while. */
const TRIAL_MS = 15000;
const NOT_AGAIN_MS = 300000;

/** A smooth picture is worth more than a sharp one when you are driving: decides how much of the look a computer can afford. */
export default class Pace {
  private step: number;
  private last = 0;
  private slowFor = 0;
  private fastFor = 0;
  private triedAt = -Infinity;
  private notBefore = 0;

  /**
   * @param start The step this computer ended on last time.
   * @param keep Called with the step to start with next time.
   */
  constructor(
    start = 0,
    private keep: (step: number) => void = () => {}
  ) {
    this.step = Math.max(0, Math.min(STEPS.length - 1, Math.floor(start) || 0));
  }

  /** How much smaller than the window the picture is drawn. */
  get share(): number {
    return STEPS[this.step].share;
  }

  /** The shadows are drawn anew every this many frames. */
  get every(): number {
    return STEPS[this.step].every;
  }

  /** Samples for smooth edges (Picture.ts). */
  get samples(): number {
    return STEPS[this.step].samples;
  }

  /** It has given up a lot: whatever isn't needed should wait. */
  get isStruggling(): boolean {
    return this.step > 2;
  }

  /** Darker corners (Picture.ts). */
  get corners(): boolean {
    return STEPS[this.step].corners;
  }

  /**
   * Call for each frame drawn.
   * @param inARow The one before it was drawn as soon as it could be, so the time since then says how long a frame takes.
   */
  drew(nowMs: number, inARow: boolean) {
    const gap = nowMs - this.last;
    this.last = nowMs;
    if (gap > PAUSE_MS) {
      this.slowFor = 0;
      return;
    }
    if (inARow && gap > SLOW_MS) {
      this.slowFor += Math.min(gap, MOST_MS);
      this.fastFor = Math.max(0, this.fastFor - 2000);
    } else {
      this.slowFor = Math.max(0, this.slowFor - gap * CREDIT);
      if (inARow) this.fastFor += gap;
    }
    if (this.slowFor > PATIENCE_MS && this.step < STEPS.length - 1) {
      const failed = nowMs - this.triedAt < TRIAL_MS;
      if (failed) this.notBefore = nowMs + NOT_AGAIN_MS;
      // Far too slow: no small steps
      this.step = Math.min(STEPS.length - 1, this.step + (!failed && gap > 2 * SLOW_MS ? 2 : 1));
      this.slowFor = this.fastFor = 0;
      this.keep(this.step);
    } else if (this.fastFor > RETRY_MS && this.step > 0 && nowMs > this.notBefore) {
      this.keep(this.step); // The step before was fine
      this.triedAt = nowMs;
      this.step--;
      this.slowFor = this.fastFor = 0;
    }
  }
}
