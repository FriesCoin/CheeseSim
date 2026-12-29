// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * What is given up on a computer that can't keep up, one step at a time. Shadows never go away, and never wait: they would lag
 * behind. The picture is never drawn much smaller than the window, nor with rougher edges: what is far away would look pixelated.
 */
const STEPS = [
  { share: 1, corners: true, air: true, samples: 4 },
  { share: 0.88, corners: true, air: true, samples: 4 },
  { share: 0.88, corners: false, air: false, samples: 4 },
  { share: 0.77, corners: false, air: false, samples: 4 },
  // Only on a Retina screen, which still gets a dot for each point of the window that way
  { share: 0.67, corners: false, air: false, samples: 4 }
];
/** Slower than this (ms a frame, about 45 a second) is too slow to drive with, if nobody knows the screen. */
const SLOW_MS = 22;
/** Else it has to be this many frames a second, or all the screen shows. A little less is all right. */
const GOAL = 90;
const ALMOST = 1.15;
/** This much of it in a row (ms) before giving something up. */
const PATIENCE_MS = 900;
/** It judges by the last frames: at least and at most this many. */
const FEWEST = 12;
const MOST = 40;
/** And without the slowest fifth: now and then a frame waits for something else (on a Mac, for whatever is drawn for the first time). */
const COUNTS = 0.8;
/** Giving everything up has to make frames at least this much shorter. If not, the picture isn't what takes so long, and it gets sharp again. */
const WORTH_IT = 0.9;
/** A gap longer than this (ms) is a pause: the window was hidden, or nothing moved. */
const PAUSE_MS = 1500;
/** After this long without trouble (ms) it tries the step before: maybe the computer was only busy, building the robot code. */
const RETRY_MS = 25000;
/** If that is too much within this time (ms), it doesn't try again for a while. */
const TRIAL_MS = 15000;
const NOT_AGAIN_MS = 300000;
/** A match has to be this long (ms) to say anything, and this share of it too slow, before the next one gets a step less. */
const SHORTEST_HOLD_MS = 5000;
const MOST_SLOW = 0.4;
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
  private gaps: number[] = [];
  private measuredAt = 0;
  private slowFor = 0;
  private fastFor = 0;
  private triedAt = -Infinity;
  /** Not up again before this, and not down again before that (ms). */
  private notUp = 0;
  private notDown = 0;
  /** Where it started giving things up, and how long a frame took there (ms). */
  private home: { step: number; usual: number } | null = null;
  /** A match is on, how long it has been measured, and how much of that was too slow (ms). */
  private held = false;
  private heldFor = 0;
  private heldSlow = 0;
  private quick = true;
  private late = 0;
  private quickAt = 0;
  private wait = QUICK_AGAIN_MS;
  private slowMs = SLOW_MS;
  /** The last step there is on this screen. */
  private end = STEPS.length - 2;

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

  /** @param hertz How many pictures a second the screen shows (0 = nobody knows). */
  setGoal(hertz: number) {
    this.slowMs = hertz < 20 ? SLOW_MS : (1000 / Math.min(GOAL, hertz)) * ALMOST;
  }

  /** @param isFine A Retina screen: more dots than anyone sees one by one. */
  setFine(isFine: boolean) {
    this.end = STEPS.length - (isFine ? 1 : 2);
    this.step = Math.min(this.step, this.end);
  }

  /**
   * While a match is on, nothing changes: that looked like a glitch in the middle of it. If it was too slow for much of the match,
   * the next one gets a step less.
   */
  hold(on: boolean) {
    if (on === this.held) return;
    this.held = on;
    const tooSlow = this.heldFor > SHORTEST_HOLD_MS && this.heldSlow > MOST_SLOW * this.heldFor;
    this.heldFor = this.heldSlow = 0;
    if (!on && tooSlow && this.step < this.end) this.change(this.step + 1);
    else this.startOver();
  }

  /** How many things it has given up. */
  get now(): number {
    return this.step;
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

  /** How many frames a second it draws (null = it had nothing to do for a while). */
  fps(nowMs: number): number | null {
    return this.gaps.length < FEWEST || nowMs - this.measuredAt > PAUSE_MS ? null : 1000 / this.usual();
  }

  /** Steam, dust, and the lamps' light in it: large, see-through and on top of each other. */
  get air(): boolean {
    return STEPS[this.step].air;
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
    if (gap > PAUSE_MS) return this.startOver();
    if (!this.quick && nowMs > this.quickAt) {
      this.quick = true;
      this.late = 0;
    } else if (this.quick && inARow && (this.step === this.end || nowMs < this.notDown)) {
      // Four good ones make up for a late one
      this.late = Math.max(0, this.late + (gap > LATE_MS ? 1 : -0.25));
      if (this.late > MOST_LATE) {
        this.quick = false;
        this.quickAt = nowMs + this.wait;
        this.wait *= 2;
      }
    }
    if (!inARow) return; // It had nothing to do: that says nothing
    this.measuredAt = nowMs;
    this.gaps.push(gap);
    if (this.gaps.length < FEWEST) return;
    if (this.gaps.length > MOST) this.gaps.shift();
    const usual = this.usual();
    if (usual > this.slowMs) {
      this.slowFor += gap;
      this.fastFor = 0;
    } else {
      this.slowFor = 0;
      this.fastFor += gap;
    }
    if (this.held) {
      this.heldFor += gap;
      if (usual > this.slowMs) this.heldSlow += gap;
      return;
    }
    if (this.slowFor > PATIENCE_MS && nowMs > this.notDown) this.giveUp(nowMs, usual);
    else if (this.fastFor > RETRY_MS && this.step > 0 && nowMs > this.notUp) {
      this.triedAt = nowMs;
      this.home = null;
      this.change(this.step - 1);
    }
  }

  /** How long a frame takes, most of the time (ms). */
  private usual(): number {
    const most = [...this.gaps].sort((a, b) => a - b).slice(0, Math.ceil(this.gaps.length * COUNTS));
    return most.reduce((sum, gap) => sum + gap, 0) / most.length;
  }

  private giveUp(nowMs: number, usual: number) {
    if (nowMs - this.triedAt < TRIAL_MS) this.notUp = nowMs + NOT_AGAIN_MS;
    this.home ??= { step: this.step, usual };
    if (this.step < this.end) return this.change(this.step + 1);
    // Nothing left to give up. Was it worth it?
    this.notDown = nowMs + NOT_AGAIN_MS;
    if (usual > WORTH_IT * this.home.usual) this.change(this.home.step);
    this.home = null;
  }

  private change(step: number) {
    this.step = step;
    this.startOver();
    this.keep(step);
  }

  private startOver() {
    this.gaps = [];
    this.slowFor = this.fastFor = 0;
  }
}
