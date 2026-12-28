// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The controllers. A plugged-in one is gamepad1 (Start + A) or gamepad2 (Start + B), as on the Driver Station. Without any,
 * the keyboard is gamepad1.
 */

import type { GamepadStatus } from "./gamepadLight";

/** What a gamepad says, in the order the Java side reads it (Runner.gamepad): sticks, buttons as numbers, PlayStation. */
export type PadState = number[];
export const NEUTRAL: PadState = Array(23).fill(0);
export type Pad = { user: 1 | 2; status: GamepadStatus };

/** The browser's standard button order: A B X Y LB RB LT RT back start LS RS up down left right guide touchpad. */
const BUTTON_KEYS = [
  ["KeyJ", "KeyK", "KeyL", "KeyI", "KeyQ", "KeyE", "KeyZ", "KeyC", "Backspace", "Enter", "", ""],
  ["Digit1", "Digit2", "Digit3", "Digit4", "", ""]
].flat();
/** Left stick x, left stick y, right stick x, right stick y: the keys for -1 and +1 (up is -1). */
const AXIS_KEYS = [
  ["KeyA", "KeyD"],
  ["KeyW", "KeyS"],
  ["ArrowLeft", "ArrowRight"],
  ["ArrowUp", "ArrowDown"]
];
const KEYS = new Set([...BUTTON_KEYS, ...AXIS_KEYS.flat()].filter((key) => key !== ""));
/** Buttons as the Java side wants them: the triggers (6, 7) go in between, as analog values. */
const BEFORE_TRIGGERS = [0, 1, 2, 3, 4, 5];
const AFTER_TRIGGERS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
/** The controller light says "receiving input" for this long after something moved (ms). */
const ACTIVE_MS = 700;

type Reading = { id: string; standard: boolean; axes: number[]; buttons: { pressed: boolean; value: number }[] };

export default class Gamepads {
  /** Which gamepad each controller is, by its browser index. */
  private users = new Map<number, 1 | 2>();
  private movedAt = new Map<number, number>();
  private held = new Set<string>();

  constructor() {
    // First in line (capture on the window), so the same keys don't also move the 3D camera
    window.addEventListener(
      "keydown",
      (event) => {
        if (!KEYS.has(event.code) || event.ctrlKey || event.metaKey || event.altKey || !this.keyboardDrives(event))
          return;
        event.preventDefault();
        event.stopImmediatePropagation();
        this.held.add(event.code);
      },
      true
    );
    window.addEventListener("keyup", (event) => this.held.delete(event.code), true);
    window.addEventListener("blur", () => this.held.clear());
  }

  private controllers(): Gamepad[] {
    return Array.from(navigator.getGamepads()).filter((pad): pad is Gamepad => pad !== null && pad.connected);
  }

  /** False for keys meant for something else: typing, a menu, or pressing the button that has the focus. */
  private keyboardDrives(event: KeyboardEvent): boolean {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest("input:not([type=checkbox]), select, textarea, [role=dialog]")) return false;
    if (event.code === "Enter" && target?.closest("button")) return false;
    return this.controllers().length === 0;
  }

  /** The keyboard as a standard gamepad. Keys are all or nothing. */
  private keyboard(): Reading {
    const on = (key: string) => Number(this.held.has(key));
    return {
      id: "Keyboard",
      standard: true,
      axes: AXIS_KEYS.map(([minus, plus]) => on(plus) - on(minus)),
      buttons: BUTTON_KEYS.map((key) => ({ pressed: on(key) === 1, value: on(key) }))
    };
  }

  read(): { states: [PadState, PadState]; pads: Pad[] } {
    const states: [PadState, PadState] = [NEUTRAL, NEUTRAL];
    const pads: Pad[] = [];
    // Browsers only deliver input to the window in front
    const focused = document.hasFocus();
    const add = (index: number, user: 1 | 2, pad: Reading) => {
      const axes = [0, 1, 2, 3].map((i) => pad.axes[i] ?? 0) as [number, number, number, number];
      const value = (i: number) => pad.buttons[i]?.value ?? 0;
      const pressed = (i: number) => Number(pad.buttons[i]?.pressed ?? false);
      if (focused) {
        const sony = /054c|dualshock|dualsense|playstation|wireless controller/i.test(pad.id);
        const [before, after] = [BEFORE_TRIGGERS.map(pressed), AFTER_TRIGGERS.map(pressed)];
        states[user - 1] = [...axes, ...before, value(6), value(7), ...after, Number(sony)];
      }
      if (axes.some((a) => Math.abs(a) > 0.15) || pad.buttons.some((b) => b.pressed || b.value > 0.1)) {
        this.movedAt.set(index, Date.now());
      }
      pads.push({
        user,
        status: {
          name: pad.id,
          standard: pad.standard,
          active: focused && Date.now() - (this.movedAt.get(index) ?? 0) < ACTIVE_MS,
          windowFocused: focused,
          sticks: axes,
          buttons: pad.buttons.map((b) => b.pressed),
          triggers: [value(6), value(7)]
        }
      });
    };

    const found = this.controllers();
    for (const index of [...this.users.keys()]) if (!found.some((g) => g.index === index)) this.users.delete(index);
    if (found.length === 0) {
      add(-1, 1, this.keyboard());
      return { states, pads };
    }
    for (const pad of found) {
      if (!this.users.has(pad.index)) {
        const taken = [...this.users.values()];
        if (taken.length >= 2) continue;
        this.users.set(pad.index, taken.includes(1) ? 2 : 1);
      }
      this.choose(pad);
      add(pad.index, this.users.get(pad.index)!, {
        id: pad.id,
        standard: pad.mapping === "standard",
        axes: [...pad.axes],
        buttons: [...pad.buttons]
      });
    }
    return { states, pads: pads.sort((a, b) => a.user - b.user) };
  }

  /** Start + A / Start + B: this controller is gamepad1 / gamepad2. The other one, if any, swaps. */
  private choose(pad: Gamepad) {
    const pressed = (i: number) => pad.buttons[i]?.pressed ?? false;
    if (!pressed(9) || !(pressed(0) || pressed(1))) return;
    const want = pressed(0) ? 1 : 2;
    for (const [index, user] of this.users) {
      if (index !== pad.index && user === want) this.users.set(index, want === 1 ? 2 : 1);
    }
    this.users.set(pad.index, want);
  }
}
