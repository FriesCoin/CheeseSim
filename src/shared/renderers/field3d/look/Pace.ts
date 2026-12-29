// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** What is given up on a computer that can't keep up, one step at a time. Reflections and shadows never go away. */
const STEPS = [
  { share: 1, every: 1, corners: true },
  { share: 0.85, every: 1, corners: true },
  { share: 0.72, every: 2, corners: true },
  { share: 0.62, every: 2, corners: false },
  { share: 0.52, every: 3, corners: false }
];
/** Slower than this (ms a frame, about 40 a second) is too slow to drive with. */
const SLOW_MS = 25;
/** This long in a row (ms) before giving something up, so loading a model doesn't count. */
const PATIENCE_MS = 1800;
/** A gap longer than this is a pause (the window was hidden, or something loaded), not a slow frame. */
const PAUSE_MS = 1000;

/**
 * A smooth picture is worth more than a sharp one when you are driving: this decides how much of the look a computer can
 * afford. It never goes back up by itself, or it would keep switching.
 */
export default class Pace {
  private step = 0;
  private last = 0;
  private slowFor = 0;

  /** How much smaller than the window the picture is drawn. */
  get share(): number {
    return STEPS[this.step].share;
  }

  /** The floor's reflections and the shadows are drawn anew every this many frames. */
  get every(): number {
    return STEPS[this.step].every;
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
    if (gap > PAUSE_MS) this.slowFor = 0;
    else if (inARow && gap > SLOW_MS) this.slowFor += gap;
    else this.slowFor = Math.max(0, this.slowFor - gap * 2);
    if (this.slowFor > PATIENCE_MS && this.step < STEPS.length - 1) {
      this.step++;
      this.slowFor = 0;
    }
  }
}
