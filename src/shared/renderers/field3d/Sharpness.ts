// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Steps down to: about half the pixels at the end, which still looks fine on the screens that need it. */
const STEPS = [1, 0.85, 0.7];
/** Slower than this (ms a frame, about 40 a second) is too slow to drive with. */
const SLOW_MS = 25;
/** This long in a row (ms) before giving up some sharpness, so loading a model doesn't count. */
const PATIENCE_MS = 2500;
/** A gap longer than this is a pause (nothing moved, or the window was hidden), not a slow frame. */
const PAUSE_MS = 250;

/**
 * Draws the field with fewer pixels on a computer that can't keep up: a smooth picture is worth more than a sharp one when
 * you are driving. It never goes back up by itself, or it would keep switching.
 */
export default class Sharpness {
  private step = 0;
  private last = 0;
  private slowFor = 0;

  /** Is this computer still keeping up with everything on? */
  get full(): boolean {
    return this.step === 0;
  }

  /** Call once for each frame drawn. @returns What to multiply the canvas' resolution by. */
  get(nowMs: number): number {
    const gap = nowMs - this.last;
    this.last = nowMs;
    if (gap > PAUSE_MS) this.slowFor = 0;
    else if (gap > SLOW_MS) this.slowFor += gap;
    else this.slowFor = Math.max(0, this.slowFor - gap * 2);
    if (this.slowFor > PATIENCE_MS && this.step < STEPS.length - 1) {
      this.step++;
      this.slowFor = 0;
    }
    return STEPS[this.step];
  }
}
