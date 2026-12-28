// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The Drive Sim's replay controls: play, slow motion, and a strip of the run to drag along, with a mark for every shot and
 * TIP. It owns the replay's clock; whoever draws the field asks `time` each frame. Styles: www/run-report.css.
 */

export type ReplayMark = { t: number; kind: "made" | "missed" | "tip"; text: string };

const SPEEDS = [0.25, 0.5, 1, 2];
const STEP = 5;

const clock = (seconds: number) => {
  const tenths = Math.max(0, Math.round(seconds * 10));
  return (
    Math.floor(tenths / 600) + ":" + String(Math.floor((tenths % 600) / 10)).padStart(2, "0") + "." + (tenths % 10)
  );
};

export default class ReplayBar {
  readonly element = document.createElement("div");
  private start = 0;
  private end = 0;
  private at = 0;
  private speed = 1;
  private playing = false;
  private lastMs = 0;
  private playButton: HTMLButtonElement;
  private strip: HTMLInputElement;
  private readout = document.createElement("output");
  private marks = document.createElement("div");
  private speedButtons: HTMLButtonElement[];

  constructor(onClose: () => void) {
    this.element.className = "replay-bar";
    this.element.hidden = true;
    this.element.setAttribute("role", "group");
    this.element.setAttribute("aria-label", "Replay");
    const button = (text: string, label: string, className: string, action: () => void) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.title = label;
      b.setAttribute("aria-label", label);
      b.className = className;
      b.addEventListener("click", action);
      return b;
    };
    this.playButton = button("Pause", "Play or pause (Space)", "primary play", () => this.toggle());
    const rail = document.createElement("div");
    rail.className = "rail";
    this.strip = document.createElement("input");
    this.strip.type = "range";
    this.strip.step = "0.01";
    this.strip.setAttribute("aria-label", "Where in the run");
    this.strip.addEventListener("input", () => {
      this.at = Number(this.strip.value);
      this.playing = false;
      this.draw();
    });
    this.marks.className = "marks";
    rail.append(this.marks, this.strip);
    const speeds = document.createElement("div");
    speeds.className = "segmented";
    this.speedButtons = SPEEDS.map((speed) =>
      button(speed + "×", speed === 1 ? "Normal speed" : speed + " times normal speed", "", () => {
        this.speed = speed;
        this.draw();
      })
    );
    speeds.append(...this.speedButtons);
    this.element.append(
      this.playButton,
      this.readout,
      rail,
      speeds,
      button("Back to driving", "Close the replay (Esc)", "", onClose)
    );
    this.element.addEventListener("keydown", (event) => {
      if (event.key === "Escape") onClose();
      else if (event.key === " " && !(event.target instanceof HTMLButtonElement)) this.toggle();
      else if (event.key === "ArrowLeft" && event.shiftKey) this.jump(-STEP);
      else if (event.key === "ArrowRight" && event.shiftKey) this.jump(STEP);
      else return;
      event.preventDefault();
      event.stopPropagation();
    });
  }

  isOpen(): boolean {
    return !this.element.hidden;
  }

  /** Shows the run from `start` to `end` (the recorder's clock) and plays it from `from`. */
  open(start: number, end: number, marks: ReplayMark[], from = start) {
    this.start = start;
    this.end = Math.max(start + 0.01, end);
    this.at = Math.max(start, from);
    this.playing = true;
    this.lastMs = 0;
    this.strip.min = String(this.start);
    this.strip.max = String(this.end);
    this.marks.replaceChildren(
      ...marks
        .filter((m) => m.t >= this.start && m.t <= this.end)
        .map((m) => {
          const mark = document.createElement("i");
          mark.className = m.kind;
          mark.title = m.text;
          mark.style.left = ((m.t - this.start) / (this.end - this.start)) * 100 + "%";
          return mark;
        })
    );
    this.element.hidden = false;
    this.draw();
    this.playButton.focus();
  }

  close() {
    this.element.hidden = true;
    this.playing = false;
  }

  /** Moves the replay on and says what moment to draw. Call once a frame. */
  time(nowMs = performance.now()): number {
    const passed = this.lastMs === 0 ? 0 : Math.min(0.25, (nowMs - this.lastMs) / 1000);
    this.lastMs = nowMs;
    if (this.playing) {
      this.at = Math.min(this.end, this.at + passed * this.speed);
      if (this.at >= this.end) this.playing = false;
      this.draw();
    }
    return this.at;
  }

  private toggle() {
    if (!this.playing && this.at >= this.end - 0.02) this.at = this.start;
    this.playing = !this.playing;
    this.draw();
  }

  private jump(seconds: number) {
    this.at = Math.max(this.start, Math.min(this.end, this.at + seconds));
    this.draw();
  }

  private draw() {
    this.strip.value = String(this.at);
    this.strip.setAttribute("aria-valuetext", clock(this.at - this.start));
    this.readout.textContent = clock(this.at - this.start);
    this.playButton.textContent = this.playing ? "Pause" : "Play";
    this.speedButtons.forEach((b, i) => b.classList.toggle("active", SPEEDS[i] === this.speed));
  }
}
