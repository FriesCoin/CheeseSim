// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** What is given up on a computer that can't keep up, one step at a time. Shadows never go away, and never wait: they would lag behind.
 * The picture is never drawn much smaller than the window, nor with rougher edges: what is far away would look pixelated. */
const STEPS = [
  { share: 1, corners: true, samples: 4 },
  { share: 0.88, corners: true, samples: 4 },
  { share: 0.88, corners: false, samples: 4 },
  { share: 0.77, corners: false, samples: 4 }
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
/**
 * The least time between two frames (ms). A 120 Hz screen (a MacBook Pro's) gets all of its frames if there is time for that many.
 * If not, every other one: an even rhythm looks smoother than a faster one with gaps.
 */
const QUICK_MS = 5;
const EVEN_MS = 9.5;
/** A quick frame that took longer than this (ms) came too late, and this many more late ones than good ones are too many. */
const LATE_MS = 13;
const MOST_LATE = 12;
/** After this long (ms) it tries again to be quick, and each time it fails twice as long. */
const QUICK_AGAIN_MS = 20000;

/** A smooth picture is worth more than a sharp one when you are driving: decides how much of the look a computer can afford. */
export default class Pace {
  private step: number;
  private last = 0;
  private slowFor = 0;
  private fastFor = 0;
  private triedAt = -Infinity;
  private notBefore = 0;
  private quick = true;
  private late = 0;
  private quickAt = 0;
  private wait = QUICK_AGAIN_MS;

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

  /** Samples for smooth edges (Picture.ts). */
  get samples(): number {
    return STEPS[this.step].samples;
  }

  /** It has given up a lot: whatever isn't needed should wait. */
  get isStruggling(): boolean {
    return this.step > 2;
  }

  /** Don't draw the next frame before this much time has passed (ms). */
  get shortestMs(): number {
    return this.quick ? QUICK_MS : EVEN_MS;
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
    if (!this.quick && nowMs > this.quickAt) {
      this.quick = true;
      this.late = 0;
    } else if (this.quick && inARow) {
      // Four good ones make up for a late one
      this.late = Math.max(0, this.late + (gap > LATE_MS ? 1 : -0.25));
      if (this.late > MOST_LATE) {
        this.quick = false;
        this.quickAt = nowMs + this.wait;
        this.wait *= 2;
      }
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
